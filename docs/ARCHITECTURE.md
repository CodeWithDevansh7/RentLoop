# RentLoop — High-Level System Design
**Version:** 1.2 | **Status:** Phase 2 architecture baseline | **Date:** 2026-12-24  
**Source:** REQUIREMENTS.md v1.1 and project instructions; delivery target now 7–8 development days.

## 1. Goals and scope
Build a college-first P2P rental marketplace with guest browsing, Google sign-in/onboarding, listings and images, discovery, blocked dates, manual bookings, verified physical handover and return, reviews, dashboard, email notifications, tests and deployment. A user can be borrower or lender depending on the resource. Payments and coordination are external. Preserve all baseline business rules, including consent, inclusive IST dates, 1–30 day rentals, fixed quotes, no same-day turnover, and historical records. The core technical highlight is booking consistency and concurrency. No new optional features before core delivery.

## 2. Architecture
Three tiers: React/Vite/TypeScript frontend, Express/TypeScript modular monolith, PostgreSQL via Prisma Client, connection pooling and Prisma Migrate (parameterized raw SQL for specialized operations). Tailwind/shadcn, React Router and Lucide UI; Zod validation, Vitest/Supertest, OpenAPI. Cloudinary and transactional email are external dependencies. Google OIDC establishes identity. A scheduled worker shares the backend code and database; it is not an independent business service. Production frontend and REST API share an HTTPS origin. No Redis, BullMQ, microservices, Kafka, Kubernetes, Elasticsearch, WebSockets, payment service or AI in the initial MVP.

```mermaid
flowchart TD
  B[Browser: React SPA] -->|HTTPS REST + cookies| A[Express modular monolith]
  A -->|Prisma / SQL transactions| P[(PostgreSQL)]
  B <-->|Sign-in redirects| G[Google OIDC]
  A <-->|Code exchange / identity validation| G
  A -->|Validated images| C[Cloudinary]
  W[Scheduled worker: same codebase] -->|Jobs and durable email events| P
  W -->|Send email| E[Email provider]
```

**Why modular monolith:** modules have explicit responsibility, but all business writes can share one ACID transaction without network calls or distributed transactions. A simpler single deployment/codebase reduces delivery and operational risk. Horizontal API scaling remains possible later, because session state and critical coordination are in PostgreSQL. A worker process can scale independently when required; splitting business modules into microservices is not justified by current load/team size.

## 3. Modules and layering
| Module | Responsibilities |
| --- | --- |
| Auth | OIDC callbacks, application access JWT, rotating refresh tokens, revocable sessions, authentication, logout |
| Users | Onboarding, college, profiles, contact preferences and consent |
| Listings | Ownership, CRUD-equivalent publish/pause/archive, images, price and discovery |
| Availability | Read calendar, scheduled occupancy, manual blocks, claim/release dates |
| Bookings | Requests/price snapshots, approval/rejection/cancellation, lifecycle, transaction coordination, expiry |
| Verification | Generate/verify operation-specific codes, expiry and rate limits; invokes booking transitions |
| Reviews | Completed-borrower eligibility, one review per booking, rating aggregation |
| Dashboard | Read queries for own listings, incoming/outgoing requests, active and historical rentals |
| Notifications | Durable event intents, email formatting/delivery outcomes and deduplication |
| Workers | Periodic expiry/no-show reconciliation, due/overdue reminders and processing email events |

```mermaid
flowchart LR
  Auth --> Users
  Listings --> Availability
  Bookings --> Users
  Bookings --> Listings
  Bookings --> Availability
  Verification --> Bookings
  Reviews --> Bookings
  Dashboard --> Users
  Dashboard --> Listings
  Dashboard --> Bookings
  Bookings --> Notifications
  Listings --> Notifications
  Worker --> Bookings
  Worker --> Notifications
```

Feature modules have routes, controllers, services, repositories, validators and types as needed; shared config, middleware, utilities and database pool. Routes define endpoints; middleware handles authentication, validation, CSRF and error handling; controllers translate HTTP; services enforce business rules, authorization and transaction boundaries; repositories use Prisma Client for routine queries and parameterized raw SQL for specialized PostgreSQL operations. The initiating service opens an interactive Prisma transaction and passes the same transaction client (tx) to all participating repositories, including raw queries. No network calls under a booking lock; keep transactions short; Prisma manages connection release. Modules call each other via explicit functions, not HTTP. Avoid circular imports, generic base repositories and DI frameworks. Dashboard and discovery may use direct purpose-built read queries instead of chaining many services.

## 4. Component communication and media
Browser uses JSON REST, cookies and CSRF header; no direct database access. Express uses Prisma Client. Only backend/worker handles external-service credentials. Cloudinary image uploads initially pass through authenticated backend with file type/size/count checks; store image identifiers and URLs, never binaries, in PostgreSQL. Upload before the short persistence transaction; if saving fails clean up uploaded images best effort. For deletion/replacement, commit database change first then delete unused media best effort. External failures cannot be atomically rolled back with PostgreSQL. Guest published-listing reads exclude private contact information and unpublished records.

## 5. Identity and sessions
Authorization Code flow via a maintained OIDC client, with PKCE, one-use short-lived state and nonce bound to the initiating browser. Use scope openid/email/profile. Validate ID token signature, issuer, audience, expiry, nonce, verified email as appropriate; use stable Google sub for unique identity, not email. Do not retain Google access or refresh tokens. First login creates the user (safe concurrent upsert); completed college onboarding required for protected business actions. College self-reported, not verified. Google profile data is not automatically public contact data.

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as RentLoop
  participant G as Google
  participant P as PostgreSQL
  B->>A: Start Google sign-in
  A-->>B: Redirect with state/nonce/PKCE challenge
  B->>G: Authenticate and consent
  G-->>B: Callback with authorization code
  B->>A: Callback
  A->>G: Exchange code with PKCE verifier
  G-->>A: ID token
  A->>A: Validate flow and token
  A->>P: Find/create user, session and refresh-token hash
  A-->>B: Set access and refresh cookies; redirect
  B->>A: Protected request with cookie
  A->>P: Check active session and user
  A-->>B: Authorized response
```

**Application session (v1.1 supersedes the earlier 24-hour JWT-only design):** issue a signed access JWT with a 15-minute maximum lifetime and a cryptographically random opaque refresh token (at least 256 bits of entropy), limited by a fixed seven-day absolute session expiry. Access JWT contains minimal user/session identifiers and validated issuer, audience and expiration; never issue an access JWT that outlives the session. Refresh token is a RentLoop credential, not a Google token. Persist only a SHA-256 hash of each high-entropy refresh token, its generation/consumption status, expiry and session relationship. Retain consumed-token hashes until the session expires so reuse is detectable. Never log either token. Each login creates an independently revocable session/token family; PostgreSQL remains authoritative. Check both the signed access JWT and active, unexpired session on protected requests, enabling immediate logout/reuse revocation at the next authorization check. This is intentionally stateful rather than fully stateless JWT authentication.

Both tokens use host-only HttpOnly cookies, Secure in production, SameSite=Lax; access cookie covers protected API requests, refresh cookie is narrowly scoped to the auth path encompassing refresh/logout (exact paths in API design). No tokens in localStorage or URLs. Session-bound signed double-submit CSRF token sent in a custom header for unsafe methods, including refresh and logout, plus strict Origin checking and same-origin production. CSRF verification at refresh/logout must work even with an expired access JWT, using the authenticated session identified by the refresh credential as appropriate. OAuth state separately protects callback. Never use GET for ordinary state mutations. Rate limit auth and refresh. Token responses must not be cached.

### 5.1 Refresh-token rotation and reuse detection

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as RentLoop
  participant P as PostgreSQL
  B->>A: Protected request with expired access JWT
  A-->>B: 401 access token expired
  B->>A: Refresh with cookie and CSRF header
  A->>P: Begin, identify and lock session
  A->>P: Revalidate refresh hash, expiry, generation, session
  alt Current valid refresh token
    A->>P: Consume old token; insert new hash; commit
    A-->>B: Set new access and refresh cookies
    B->>A: Retry original request once
  else Known previously consumed refresh token
    A->>P: Revoke affected session family; commit
    A-->>B: Clear cookies; require Google sign-in
  else Unknown token or invalid/expired/revoked session
    A-->>B: Reject refresh; require sign-in
  end
```

Rotation is atomic and serialized using a session-row lock: only one refresh with the current token can succeed; known consumed token reuse revokes the affected session family, including newly issued tokens through session checks. Unknown tokens must not cause arbitrary session revocations. No grace window or unbounded retries in MVP. Refresh only upon confirmed access expiry, coalesce concurrent requests into one refresh per browser origin where supported (single-flight in-tab and cross-tab coordination, checking whether another tab already refreshed before sending); otherwise fail closed and reauthenticate if a concurrent refresh or lost response triggers reuse detection. Never automatically retry a failed refresh endlessly, and do not refresh for authorization errors. Retry the original request only once when authentication middleware rejected it before business effects. Absolute session expiry never extends through rotation; after seven days sign in again. Logout authorizes the request via the current access session or valid refresh credential, revokes the session and clears both cookies and associated CSRF state. Periodically clean expired session families and related token history; no separate Redis infrastructure.

**Trade-offs:** refresh tokens enable shorter access exposure and convenient renewal, but are sensitive credentials that add rotation, replay handling and database state. Rotation detects reuse only when an already-consumed token is presented; it does not prevent all theft or XSS. Strict reuse detection may require legitimate sign-in again if concurrent tabs or a lost network response present a consumed token. We deliberately prefer this fail-closed behavior over a complex grace window. No device-bound tokens/DPoP or Google offline access in MVP.

Resource ownership and participation checked in services, not trusted from frontend. Contacts shared only with consent between confirmed/active participants; both must consent to an available coordination method before commitment. External links for email/call/WhatsApp; phone optional/unverified; avoid private residential pickup locations.

### 5.2 Database access decision (v1.2)
User-approved Prisma ORM replaces the raw-pg-only approach to save development time. Use Prisma Client for routine queries, interactive transactions for multi-step operations, and tagged-template parameterized tx.$queryRaw / tx.$executeRaw for row locks, DB clock, efficient calendar inserts and worker claims. No separate raw pg pool for business transactions. PostgreSQL constraints remain authoritative; preserve custom CHECK constraints, composite keys, partial unique indexes and generated pricing columns using customized Prisma migrations as required by the selected stable version. Use Prisma Migrate, review generated SQL, test on real PostgreSQL, and never use db push as the production migration workflow. The exact stable Prisma version and adapter configuration will be selected during project initialization. The booking and refresh-token designs, deadlines and security rules are unchanged.

## 6. Booking engine: business invariants
Booking status transitions:

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> CONFIRMED: Approved
  PENDING --> REJECTED
  PENDING --> CANCELLED
  PENDING --> EXPIRED
  CONFIRMED --> ACTIVE: Handover verified
  CONFIRMED --> CANCELLED
  CONFIRMED --> EXPIRED: No-show
  ACTIVE --> COMPLETED: Return verified
  COMPLETED --> [*]
  REJECTED --> [*]
  CANCELLED --> [*]
  EXPIRED --> [*]
```

- Every listing is one physical item. PENDING is a request, not a reservation; different borrowers may request overlapping dates; same borrower may not have overlapping pending requests for one listing.
- Inclusive IST date intervals; overlap iff A.start <= B.end AND B.start <= A.end. Duration = end − start + 1; same day allowed. Maximum 30 days (or lower lender maximum), start not past. Price/total fixed upon submission. No date editing or extensions.
- Reservation claims and personal blocks must never conflict for the same scheduled day/item. Confirmed and active scheduled reservations protected; completed occupancy retained historically, unneeded future dates released. Cancellation and no-show release reservation claims while keeping booking history.
- PENDING expires at min(creation + 48 hours, end of scheduled pickup day IST). CONFIRMED expires if not collected before the scheduled end day finishes. Expiry evaluated using authoritative current time at the action, after lock acquisition; use IST calendar boundary for dates and UTC instants for timestamps.
- One physically ACTIVE rental per listing regardless of scheduled ranges. Overdue is derived from ACTIVE plus past due day.
- Pause/archival rejects pending requests in same transaction; pause preserves existing commitments. Archive disallowed while confirmed/active exist. Quotes remain unchanged by later price changes.
- PENDING borrower cancellation; confirmed cancellation by either participant before handover with recorded reason, time and actor. Active/terminal cancellation denied. No resurrecting rejected requests.
- Approval rechecks ownership, pending and expiry, publication, dates, blocks, overlaps and contact consent. Manual vs automatic rejection reasons tracked. Approved booking and conflicting pending rejections atomic. Repeated actions do not create additional outcomes.

### 6.1 Scheduled calendar and physical possession are distinct
Choose a bounded per-day calendar claim approach as the logical availability model. Each reserved calendar day or lender-blocked day has a single exclusive claim for that listing. A database uniqueness invariant over listing and day prevents booking/booking and booking/block conflicts. Only committed reservations and blocks create claims; pending requests do not. At most 30 days per booking, making small batches of daily claims straightforward. Personal block ranges can be represented by daily claims; bound the allowed range in database/API design to avoid unbounded writes. Exact tables, indexes and claim shape are deferred to Phase 3.

Alternatives: range overlap checks only (unsafe under races without correct locking); a PostgreSQL range/exclusion constraint over a unified reservations/blocks calendar (more compact and elegant for large intervals, but more specialized); serializable isolation with conflict retries (valid but more global retry complexity). Per-day claims fit the maximum rental duration, simple uniqueness and a small number of specialized SQL operations. Treat calendar claims as derived, transactionally maintained authoritative scheduling data in PostgreSQL, never Redis. A separate database invariant permits at most one ACTIVE booking per listing (conditional uniqueness). These do not replace business validation.

Physical occupancy remains separate from reservation claims: if an overdue active booking extends into a later confirmed slot, do not extend its scheduled claims into that booking's days or cancel the future booking. Upcoming bookings remain reservations, but physical handover must wait. Check actual possession and actual return date for handover. On early return retain occupancy through actual return day and release scheduled future days starting next day. On late return, preserve old scheduled history and actual timestamps; use the last actual return date guard for no same-day turnover rather than inserting a conflicting claim over a later booking. Browsing shows scheduled availability and known current overdue/current-day restrictions; future possession is not guaranteed. Reject new requests/blocks for physically unavailable current dates where appropriate; no indefinite blocking of all future dates. Later confirmed participants may cancel, or collect after the return day within the remaining interval.

### 6.2 Concurrency strategy
Choose pessimistic row-level locking on the stable **listing row**, plus transactions and database invariants. PostgreSQL default READ COMMITTED is adequate if every relevant write acquires the same listing lock first and re-reads state after acquisition. The listing exists even when no reservations exist, so locking it prevents the empty-result race. Every mutation of booking/availability-sensitive state (new request, approval/rejection/cancel, block/unblock, listing price or status changes, handover/return, expiry/no-show, code state where relevant) takes that lock before dependent booking rows, in deterministic order if touching multiple rows. No JS mutex, global table lock, or distributed Redis lock. Every repository in a transaction uses the same Prisma transaction client; SELECT ... FOR UPDATE via tx.$queryRaw and all ORM reads/writes must share it.

```mermaid
sequenceDiagram
  participant A as Approval A
  participant P as PostgreSQL
  participant B as Approval B
  A->>P: Begin and lock listing
  B->>P: Begin and attempt same listing lock
  Note over B,P: B waits
  A->>P: Read fresh booking/availability
  A->>P: Claim dates, confirm A, reject overlaps, add events
  A->>P: Commit and release lock
  P-->>B: Lock acquired
  B->>P: Re-read state and claims
  B->>P: Detect conflict or rejected status
  B->>P: Roll back/no-op
```

Under lock, reconcile expired pending/no-show records as needed (and persist expiry/event intents when required); validate action time, ownership and state, check overlapping claims/current physical restrictions, apply changes and notify via durable events; commit. If invalid, no partial approval; expected conflicts produce a meaningful conflict response. Use fresh DB wall-clock after waiting (not a transaction-start timestamp). Expired no-shows must not unnecessarily block new valid requests if the worker is late; mutation reconciles stale claims before availability check. Discovery can derive expiration from authoritative deadlines even when persisted states lag. Guard approval, handover and cancellation against delayed jobs; a handover may never occur outside the scheduled dates. Notification I/O happens only after commit.

Example: A requests 25–27 Dec, B 27–29 Dec. Both pending allowed. On A approval, claim 25–27; reject B automatically. B cannot confirm even if another HTTP request was simultaneous. C requests 28–30 Dec and may be approved. If a lender blocks 27 Dec before A approval, A is rejected instead. If A commits first, block fails. Transactions ensure event intents and actions commit together. Per-item serialization is intentional: unrelated listings still proceed concurrently; a short lock is preferable to subtle optimistic version/retry logic. Row lock alone doesn't protect against an errant writer that bypasses it; database uniqueness is a safety net. Constraints supplement the lock, not authorization/state rules.

### 6.3 Verification and actual rental lifecycle
```mermaid
sequenceDiagram
  participant B as Borrower
  participant L as Lender
  participant A as Backend
  B->>A: Generate handover code for confirmed booking
  A-->>B: Six-digit code
  B->>L: Share code at meeting
  L->>A: Verify handover code
  A->>A: Lock listing; validate role, state, dates, physical availability, code
  A-->>L: ACTIVE, actual handover recorded
  L->>A: Generate separate return code
  A-->>L: Six-digit code
  L->>B: Share after returned item inspected
  B->>A: Verify return code
  A->>A: Lock listing; validate; complete; release eligible dates
  A-->>B: COMPLETED
```

Codes are mutually acknowledged handover/return, not proof of physical delivery, payment or dispute resolution. CSPRNG six digits, 10-minute expiry, one-time use, operation/booking/generation scoped. Persist keyed HMAC verifier using server secret (ordinary unsalted hash of six digits is easily enumerable); plaintext delivered only to the authorized generating participant, never logged or stored; regenerate if lost. Generation invalidates old code. Limit five failed attempts per verification window and generation cooldown (60 seconds), enforce persistent booking/operation attempt budget across regenerations, plus user/IP limits; handle expiry and abuse without relying on process-local counters. Commit failed attempt updates even when verification fails; successful consume and transition in same transaction; repeat does not transition twice. Code access stops when state changes; only borrower generates handover, lender verifies; only lender generates return, borrower verifies. Use fresh time and possession checks in handover. Handover only within scheduled range, no second ACTIVE rental, no new handover on actual return day. Return allowed after due date. Overdue remains active until verified return; the next confirmed reservation stays intact, but cannot be handed over while item is still out or on actual return day.

## 7. Background jobs and notifications
Choose one scheduled worker process from same backend image/codebase. Poll once per minute in bounded batches, with no overlapping ticks. Worker calls same booking service/lock protocol as API (not independent direct status writes). On restart rescan persisted jobs and overdue deadlines; use UTC instants and IST date decisions. Jobs: expire pending; expire no-show confirmed and release claims; create due-date and one overdue email reminder for active rentals; process durable email intents. Send reminders only if booking still eligible at dispatch check, never knowingly send completed/outdated reminders. A race after the dispatch check cannot be recalled; no email call while holding a booking lock. Dashboard reads current authoritative state and derives overdue/expired status as needed, no realtime notification center.

```mermaid
flowchart LR
  A[Booking transaction] -->|State changes| P[(PostgreSQL)]
  A -->|Email intent in same transaction| P
  W[Minute scheduler] -->|Scan deadlines, reconcile| P
  W -->|Claim pending email intent| P
  W -->|Send outside transaction| E[Email provider]
  W -->|Record result / retry| P
```

Transactional outbox: a durable, uniquely keyed intent for relevant booking events and reminder types is inserted in the same transaction as the business outcome. Notification failure cannot invalidate a committed booking. One worker claims persisted events with a short lease/claim, performs provider I/O outside transaction, records success/failure. Use bounded retries/backoff for known transient failure, logs and terminal failed state. Unique event keys prevent duplicate intent creation; use the same provider idempotency key if supported. A provider timeout/crash after send but before recording cannot guarantee exactly-once email. For best-effort MVP without provider deduplication, mark ambiguous sends uncertain and do not blindly resend (may miss email but avoids intentional duplicates). Recheck reminder eligibility before sending; retain dashboard as source of truth. New request, approval/rejection/expiry, cancellation and reminders per requirements, including automatically rejected borrowers. No Redis/BullMQ: PostgreSQL durable intent and periodic scan sufficient; later consider queue for high throughput, independent workers, richer retry monitoring.

## 8. Caching and performance
No application data cache initially. PostgreSQL authoritative, with appropriate indexes on lookup/filter/ownership/date/state and job deadlines, bounded pagination and Prisma/driver pooling (size tuned against DB connection limits). Ratings computed from reviews; no denormalized cache until measured. Profile/listing pages query directly; static assets and Cloudinary images may use normal HTTP/CDN caching; private responses no-store. Availability can change between search and request; revalidate under lock for mutations, never trust frontend or Redis. Measure typical API latency against 500 ms target excluding external services, not an SLA. If a demonstrable bottleneck occurs, cache noncritical public listing/category read data with short TTL and invalidation. Do not cache booking decisions.

## 9. Security and reliability
- HTTPS; secure cookie and CSRF controls, correct proxy trust, restrictive origin/CORS if needed; standard security headers and safe output handling. Validate Zod payloads, allowlisted sort/filter values, parameterized SQL, resource authorization; enforce onboarding, ownership and participant roles.
- Protect private contact details and verification secrets, access JWT and refresh tokens, Google client secret and provider keys; environment variables/secret store, never git or logs. Store minimal identity/PII. Guests never see private records. Avoid sensitive payload logs.
- Validate image type/count/size before upload, random names, no arbitrary remote URLs. Rate limit authentication/refresh, code generation/verification and write routes; persistent code counters plus optional gateway/app rate limiting.
- Database transactions and constraints; centralized typed error mapping, automatic Prisma transaction rollback and connection release, lock/statement timeouts and bounded retry on transient deadlock/serialization errors, no retry loops for invalid business decisions. Return deterministic state/conflict for duplicate requests where possible.
- Structured request logs with request ID; job outcome, duration and errors, health/readiness checks and database connection checks. Readiness fails if DB unavailable. No external email or Cloudinary health requirement for ordinary reads. Graceful shutdown stops accepting work, drains requests/jobs and closes pool.
- Use managed PostgreSQL with backups if practical (verify backup and restore policy); else persistent volume, scheduled backups outside host and restore test. Migration once before rollout; secrets and DB private network. No HA guarantee in MVP.

## 10. Deployment and CI/CD
```mermaid
flowchart TD
  U[User browser] -->|HTTPS| T[Platform TLS routing]
  T --> A[App container: Express + built React SPA]
  A --> P[(PostgreSQL)]
  W[Worker container: same backend image] --> P
  W --> E[Email provider]
  A --> C[Cloudinary / Google OIDC]
  GH[GitHub Actions] -->|Lint, typecheck, tests, build| I[Docker image]
  I --> A
  I --> W
```

Local Docker Compose for API/worker/PostgreSQL (frontend Vite dev server may run separately with /api proxy); production use one app origin serving built SPA and REST routes, one always-on worker, persistent managed DB if feasible. Keep deployment provider choice for deployment phase; platform TLS routing preferred, Nginx only if host needs a reverse proxy. No exposed public PostgreSQL port in production. Same application image, worker uses different entry command; separate logical execution, not microservices. GitHub Actions checks lint/typecheck, unit/integration with real PostgreSQL, build; after successful checks deploy/migrate using chosen host's supported mechanism. Deploy review/verification, rollback app when compatible with migrations, database backups. Use bounded connection pools for both processes. If hosting constraints prevent a separate worker, run one scheduler in single app instance with same durable intents; no multiple active schedulers without safe claims.

## 11. Test and acceptance strategy
Write tests as backend modules are implemented; critical concurrency tests use real PostgreSQL and independent concurrent Prisma transactions, simultaneous attempts with controlled scheduling; mocks cannot verify locks/constraints. Test overlapping approvals, booking vs block, duplicate same-borrower pending, non-overlapping success, simultaneous handovers, approval vs expiry/cancel/pause, rollback on partial failure, no-show with job late, early return / overdue / actual return day, contacts/ownership, immutable quotes, invalid or replayed code, persistent failed attempts, review eligibility and duplicate review, failed notification, reminder dedup and outdated reminder suppression. Test access expiry, normal refresh, refresh hash storage, replay-driven family revocation, simultaneous refresh, revoked/expired session, absolute expiry, logout after access expiry, CSRF on refresh/logout, failed refresh and single retry. Test calendar boundaries in IST including same-day, touching inclusively, start/end rules. Confirm guest read and onboarding checks. Unit tests for state rules, date calculation, pricing, expiry, permissions. Supertest + integration DB for protected actions; mock OIDC/email/cloud for deterministic automated tests and verify real login/upload/email in deployment smoke tests. No performance or correctness tests have been executed yet; this is design, not implementation.

## 12. Architectural decision record
| Decision | Reason | Trade-off / alternative |
| --- | --- | --- |
| Modular monolith | Simplicity and ACID transaction across modules | Less independent scaling than microservices |
| PostgreSQL + Prisma ORM with targeted raw SQL | Faster type-safe CRUD and migrations while retaining native locks/constraints | Some DB-specific features require custom migration SQL or raw queries |
| Per-listing row lock + per-day unique claims | Safe shared lock even when no reservations; simple bounded calendar | Serializes same-item writes; more rows than range exclusion |
| Separate physical state invariant | Overdue physical possession differs from reservation | More action-time checks |
| OIDC + short-lived access JWT + rotating opaque refresh token + revocable session | Short access exposure, seamless renewal, replay detection, immediate revocation | DB lookup, token-history storage and strict concurrent-refresh handling |
| Same-origin deployment | Simpler cookies, CORS and CSRF | Frontend/backend deploy together |
| Scheduled worker + outbox | Durable jobs without queue infrastructure | Minute-granularity and best-effort email |
| No app cache | Avoid invalidation and stale decisions | Lower peak read scaling; measure first |
| Backend-mediated bounded image upload | Simple validation and authorization | API bandwidth vs direct signed upload |
| External coordination/payments | Deadline and requirements | No in-app payment/dispute verification |
| Docker + CI | Reproducible deployment and integration tests | Extra setup, avoid orchestration platforms |

## 13. Delivery plan (7–8 days)
Day 1: finalize database design, API design, skeleton/Compose. Day 2: OAuth, rotating refresh sessions, profile and auth tests. Day 3: listings, images, browse, filters, date blocks; start assisted frontend in parallel. Day 4: booking requests, approval/rejection/cancellation, locks, claims and race tests. Day 5: handover/return, overdue, dashboard integration, lifecycle tests. Day 6: frontend integration, reviews, worker/outbox and emails. Day 7: regression, container/CI, OpenAPI, deployment and smoke test. Day 8 if available: deployment fixes, demo/readme/interview practice. This compresses the original roadmap; prioritize working core, incremental tests, and modest UI polish, not optional features. Timeline is a target, not a guarantee.

## 14. Interview summary
RentLoop is a three-tier application with a modular monolith and one transactional relational database. Booking approval serializes writers on the individual listing, revalidates under lock, and uses exclusive calendar claims as a database backstop. Pending requests do not reserve inventory. Physical possession is independently guarded to handle overdue rentals and no same-day turnover. State transitions, cancellations and event intents commit atomically; durable notification processing is asynchronous and best effort. PostgreSQL remains the source of truth even if workers are delayed. Simplicity is deliberate: an outbox and a scheduled worker provide meaningful reliability, with Redis/queues and service extraction only when actual needs arise.

## 15. Next phase
Phase 3: database design and ER diagram, then API contracts. Do not implement code until those decisions are finalized. Exact table/column definitions, constraints/index syntax, endpoints, library and provider selection deferred. Add this document to ChatGPT project sources and to local docs/ARCHITECTURE.md; commit it alongside REQUIREMENTS.md. Minor defaults newly decided in HLD: bounded per-day claims, 15-minute access JWT and rotating opaque refresh tokens with revocable seven-day absolute sessions, 10-minute verification code with attempt limits, minute scheduler, durable email intents, same-origin production. Revisit these only if implementation or hosting constraints justify a change.

## Design references
- PostgreSQL explicit locking: https://www.postgresql.org/docs/current/explicit-locking.html
- Google OpenID Connect: https://developers.google.com/identity/openid-connect/openid-connect
- OWASP CSRF prevention: https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
- OWASP session management: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- RFC 9700, OAuth 2.0 security best current practice, refresh token protection: https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14
- OWASP OAuth 2.0 cheat sheet: https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html
