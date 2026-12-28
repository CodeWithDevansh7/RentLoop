# RentLoop — Development Progress

**Last updated:** 2026-12-28 (Day 6 checkpoint)\
**Status:** Phases 1–8 complete, including functional listing and booking frontends. Developer reported final automated and manual verification complete for Phase 8. Phase 9 — Handover, Return and Rental Lifecycle is next.

## Completed Phases

- [x] Phase 1 — Requirements and Planning
- [x] Phase 2 — High-Level System Design
- [x] Phase 3 — Database Design
- [x] Phase 4 — API Design and Contracts
- [x] Phase 5 — Project Initialization and Development Environment Setup
- [x] Phase 6 — Authentication and Onboarding
- [x] Phase 7 — Listings and Availability (backend, functional frontend and final verification)

- [x] Phase 8 — Booking Engine and Concurrency Control (backend, functional frontend and final verification)

## Upcoming Phases
- [ ] Phase 9 — Handover, Return and Rental Lifecycle
- [ ] Phase 10 — Frontend Integration and UI/UX Polishing
- [ ] Phase 11 — Reviews, Notifications and Background Jobs
- [ ] Phase 12 — Testing, Docker and CI/CD
- [ ] Phase 13 — Deployment and Documentation

## Environment Decisions

| Component        | Configuration                                                                  |
| ---------------- | ------------------------------------------------------------------------------ |
| Runtime          | Node.js v26.13.0 LTS; npm v11.20.0                                             |
| Development      | Windows, VS Code, PowerShell                                                   |
| Repository       | Single Git repository; independent frontend and backend packages and lockfiles |
| Frontend         | [http://localhost:5173](http://localhost:5173)                                 |
| Backend          | [http://localhost:5000](http://localhost:5000)                                 |
| Container engine | Docker Desktop with WSL2                                                       |
| PostgreSQL       | 17.12; development database rentloop; isolated test database rentloop_test     |
| Database access  | Windows host 127.0.0.1:5433 → container port 5432                              |
| Time handling    | Database timezone UTC; inclusive rental calendar dates interpreted in IST      |

## Implementation Decisions — Phase 5

### Backend and Frontend

- Express 5, TypeScript 6, strict compiler configuration, ESM and NodeNext module resolution; tsx for development and tsc for production builds.
- Separate app.ts and server.ts for testability; server startup handles listen errors.
- React, Vite, TypeScript, Tailwind CSS via Vite plugin, shadcn/ui (neutral base theme), React Router declarative mode and Lucide React.
- Configured @/ aliases and Vite proxy for /api and /health; browser requests use the same origin in development.
- Oxlint used for backend and frontend; targeted exception for shadcn's generated buttonVariants export.
- Development and production builds verified.

### PostgreSQL and Docker

- Official PostgreSQL 17.12 image managed through Docker Compose; use PostgreSQL 17 in local development, CI and production.
- Local user rentloop; database published only on loopback port 5433, leaving the existing Windows port 5432 installation untouched.
- Persistent postgres_data named volume, pg_isready health check and unless-stopped restart policy.
- Container health, mapped port and authenticated connection verified.

### Prisma and Database Integrity

- Maintained Prisma ORM 7; pinned matching CLI, Client and PostgreSQL adapter versions; exact versions recorded in package files and lockfiles.
- One shared Prisma Client per process, using @prisma/adapter-pg and a bounded pool of five connections.
- Generated ESM client under backend/src/generated/prisma; generated files excluded from Git and linting.
- All 12 domain tables implemented through the canonical SQL-first Prisma migration (0_init); seeded seven categories and five initial colleges (college migration 1_seed_colleges).
- Reviewed Prisma introspection; PascalCase models and camelCase fields preserve physical snake_case names through @map and @@map.
- Corrected Prisma-side one-to-many relationships for session token history and listing booking history; retained conditional unique indexes.
- Native CHECK constraints, partial and expression indexes, composite foreign keys, generated booking total and deferrable image-position uniqueness remain enforced in PostgreSQL.
- Treat booking total as read-only; never assume listing ID or session ID is globally unique because of a partial unique index.
- Use parameterized raw SQL through the same Prisma transaction client for specialized operations. Review all migrations before application; never edit applied migrations or use db push for production.
- Migration status, schema compatibility, generated client connectivity and reference-data reads verified.

### Configuration and HTTP Foundation

- Centralized typed, immutable Zod 4 configuration with fail-fast validation; root Compose and backend environment files separated. Only placeholder .env.example files are committed.
- Independent 256-bit secrets for access JWT, CSRF, OAuth flow and rental verification; exact application origin and callback validation; HTTPS and Google credentials required in production.
- Helmet security headers with local-development settings; server-generated UUID request IDs, safe structured logging, consistent API error envelopes, AppError, centralized error middleware and JSON 404 responses.
- Independent GET /health/live and GET /health/ready endpoints; readiness uses bounded database queries and checks required migrations. Database outage and recovery verified.
- Feature-specific authentication, authorization, throttling, route-level parsing and provider validation are added with each module; the authentication implementation is detailed in Phase 6.

### Automated Testing

- Vitest and Supertest configured with six initial integration tests for liveness, readiness, request IDs/security headers, standardized errors and seeded categories/colleges.
- Tests use isolated rentloop_test database with the same migrations, guarded database-name validation and independent test secrets.
- Backend lint, type checking, production build and initial integration tests reported verified.
- Cross-file test parallelism disabled initially; concurrent transaction tests will execute inside relevant integration tests.

## Phase 6 — Authentication and Onboarding (Day 3)

### 6.1 — Google OAuth configuration and dependencies

- [x] Configured Google Cloud OAuth web application and registered same-origin callback at [http://localhost:5173/api/v1/auth/google/callback](http://localhost:5173/api/v1/auth/google/callback).
- [x] Installed maintained OpenID Connect client, JOSE/JWT, cookie parsing and rate-limiting dependencies; exact resolved versions are recorded in the backend lockfile.
- [x] Extended centralized environment validation for OAuth settings and independent secrets; production requires HTTPS and configured Google credentials.
- [x] Verified initial integration tests after restoring local PostgreSQL connectivity.

### 6.2 — Authentication primitives

- [x] Implemented HS256 access JWT signing and verification with fixed algorithm, issuer, audience, subject and session claims; maximum lifetime 15 minutes, capped by session expiry.
- [x] Implemented 256-bit opaque refresh-token generation, canonical format validation and SHA-256 hashing. No plaintext refresh tokens retained in PostgreSQL.
- [x] Implemented session-bound HMAC CSRF token generation and constant-time validation.
- [x] Centralized cookie setting and clearing, matching local/production attributes and absolute expiry.
- [x] Added unit tests and configured Node types for backend TypeScript tests.

### 6.3 — Google OpenID Connect authorization-code flow

- [x] Implemented provider discovery, Authorization Code flow, S256 PKCE, state and nonce.
- [x] Implemented short-lived authenticated/encrypted browser-bound flow cookie, fixed callback validation and provider claim validation.
- [x] Validated Google identity using the stable subject identifier and verified email.
- [x] Added Google start/callback routes, fixed success/failure redirects and no-referrer handling.
- [x] Kept Google access/refresh tokens out of database storage and application logs.
- [x] Added deterministic provider/flow tests without requiring live Google credentials.

### 6.4 — Application login and session creation

- [x] Implemented transactional Google subject-based user upsert, session creation and generation-one refresh-token insertion.
- [x] Preserved existing onboarding/profile information on returning Google login and did not merge accounts by email.
- [x] Used database time for session lifetime and issued access JWT capped by the absolute seven-day session expiry.
- [x] Committed database changes before sending login cookies; Google exchange occurs outside database transactions.
- [x] Added real PostgreSQL integration tests.

### 6.5 — Refresh-token rotation and reuse detection

- [x] Implemented refresh credential lookup, exact Origin and session-bound CSRF validation.
- [x] Implemented parameterized SELECT FOR UPDATE on the session row, READ COMMITTED transactions, fresh token/session reads and database clock after locking.
- [x] Atomically consumed the current token and inserted the next generation with unchanged absolute expiry.
- [x] Committed TOKEN_REUSE revocation before returning the reuse detected error; unknown tokens do not revoke arbitrary families.
- [x] Implemented refresh endpoint and IP/session throttling.
- [x] Added real PostgreSQL tests including simultaneous refresh requests.

### 6.6 — Authentication middleware, session probe and logout

- [x] Implemented access authentication with database-backed session and user checks.
- [x] Implemented read-only session probe (AUTHENTICATED or REFRESH_REQUIRED), including missing/expired access-cookie recovery.
- [x] Implemented logout with active-session authorization, Origin/CSRF checks, locking, revocation and cookie clearing.
- [x] Rejected mismatched session credentials, malformed/duplicate auth cookies and invalid session states.
- [x] Added middleware and integration tests.

### 6.7 — Profiles, college onboarding and catalog

- [x] Implemented GET and PATCH /users/me with strict allowlisted profile fields and optional contact information.
- [x] Implemented existing college selection or case-insensitive custom college upsert, atomically with profile update.
- [x] Implemented college directory search and bounded pagination, plus seeded category retrieval.
- [x] Implemented onboarding guard; Google-managed identity fields cannot be modified through the profile API.
- [x] Added validation, authorization, onboarding and concurrent college creation tests.

### 6.8 — Security hardening

- [x] Centralized express-rate-limit configuration with bounded in-process storage (10,000 keys per limiter; new keys throttled at capacity, no eviction of active counters).
- [x] Applied global API IP throttling and preserved OAuth, refresh, session probe, logout and per-user write limits.
- [x] Standardized RATE_LIMITED responses (429) and Retry-After headers.
- [x] Configured transaction acquisition wait (2 seconds), interactive timeout (5 seconds), transaction-local PostgreSQL lock timeout (2 seconds) and statement timeout (4 seconds).
- [x] Mapped temporary Prisma/PostgreSQL errors to sanitized 503 responses before generic error conversion.
- [x] Retained request ID, route-template logging and sanitized error classification without logging headers, credentials or OAuth query parameters.
- [x] Maintained default untrusted reverse-proxy configuration pending actual production topology.
- [x] Added bounded-store, database-error classification, HTTP rate-limit, real PostgreSQL lock-timeout and error-handler regression tests.

### 6.9 — Frontend authentication integration

- [x] Implemented shared same-origin Fetch API client and typed authentication responses.
- [x] Implemented React authentication context, session restoration, protected routes and onboarding guards.
- [x] Implemented demand-driven refresh: probe before rotation, coalesce in-tab requests, retry eligible authentication-rejected requests at most once, and fail closed on ambiguous rotation.
- [x] Implemented origin-scoped Web Locks for refresh/logout coordination where supported, and BroadcastChannel notifications.
- [x] Bound the active frontend instance to its original session CSRF value to detect unexpected account/session switches.
- [x] Implemented Google sign-in, searchable college onboarding, temporary authenticated dashboard and logout.
- [x] Kept access and refresh tokens in HttpOnly cookies; no authentication or CSRF tokens persisted to browser storage.
- [x] Added frontend Vitest authentication-client tests.
- [x] Browser verification of Google login, onboarding, reload/session restoration, refresh rotation, multi-tab flow, CSRF rejection, logout and protected navigation reported complete by developer.

### 6.10 — Final regression and completion gate

- [x] Backend and frontend authentication flows, regression testing and Git commit reported complete by developer at the start of Phase 7.
- [ ] Record exact final backend and frontend test totals from local output (not supplied in this tracker).

## Phase 7 — Listings and Availability (Days 4–5)

Implementation and final verification status below reflect the developer's reported completion of Phase 7. Exact final backend test counts, commit hashes and local command output were not supplied; no independent execution against the local repository was performed.

### 7.1 — Listing foundation

- [x] Added feature-local listing validators, types, privacy-safe Prisma projections and DTO mappers.
- [x] Implemented listing fields, condition/status enums, category slug, decimal-string money, inclusive date-range and bounded query validation.
- [x] Reused pagination helpers with limit-plus-one and hasNext metadata.
- [x] Organized feature-local unit and integration tests.

### 7.2 — Cloudinary and image management

- [x] Configured Cloudinary SDK and environment validation; installed Multer and Sharp with lockfile-pinned dependencies.
- [x] Implemented bounded multipart uploads with temporary-file cleanup and request limits; 1–5 image gallery, 5 MiB per image, 25 MiB aggregate file cap and bounded metadata.
- [x] Validated JPEG/PNG/WebP content signatures, MIME types, decodability, animation restrictions and dimensions; normalized images and stripped metadata.
- [x] Generated server-owned Cloudinary public IDs; persisted trusted HTTPS URLs only; implemented best-effort cleanup and safe handling of ambiguous persistence.
- [x] Added deterministic image tests; resolved Windows Sharp file-handle cleanup issue.
- [x] Real Cloudinary smoke test reported successful after correcting provider API key permissions.

### 7.3 — Listing creation and editing

- [x] Implemented listing create, metadata PATCH and complete ordered gallery replacement.
- [x] Derived owner and creation college from authenticated user; enforced onboarding, ownership, origin, CSRF and per-user rate limits.
- [x] Preserved decimal monetary values, existing booking quotes and material-edit restrictions while commitments exist.
- [x] Used listing row locks and fresh reads for sensitive updates; reused transaction-local timeouts.
- [x] Preserved retained image IDs and deferrable position uniqueness; performed external uploads and cleanup outside locks.
- [x] Added initial booking deadline reconciliation with contact clearing, no-show claim release and transactional expiry outbox intents.
- [x] Added real PostgreSQL write and authorization tests and mock image-storage tests.

### 7.4 — Marketplace discovery

- [x] Added optional authentication for public reads, published marketplace browsing, individual listing detail and owner's listing retrieval.
- [x] Implemented literal case-insensitive title search, category/college/price/date filters, global price sorting and same-college priority for default newest sorting.
- [x] Used bounded pagination and batched ratings, avoiding per-listing rating lookups.
- [x] Implemented hidden-listing visibility rules and privacy-safe owner/media projections.
- [x] Applied effective reservation and physical current-day restrictions in discovery; used consistent REPEATABLE READ snapshots for multi-query reads.
- [x] Added real PostgreSQL discovery integration tests, including malformed optional credentials.

### 7.5 — Listing lifecycle

- [x] Implemented publish/resume, pause and terminal archive status commands with same-state no-op behaviour.
- [x] Disallowed archiving while effective confirmed or active commitments exist; preserved confirmed/active rentals on pause.
- [x] Atomically rejected affected pending bookings, cleared contact snapshots and added BOOKING_REJECTED outbox intents.
- [x] Reused locked preparation and commit-on-business-rejection reconciliation pattern.
- [x] Added lifecycle regression tests including no-show expiry and retention of images/claims.

### 7.6 — Availability calendar

- [x] Implemented bounded inclusive IST date calendar (1–90 days) and all six contract states.
- [x] Applied precedence PAST > RESERVED/BLOCKED > PHYSICALLY_UNAVAILABLE > listing availability.
- [x] Implemented overdue warning and actual-return-today restrictions; pending requests do not reserve inventory.
- [x] Preserved public/owner visibility and read-only effective deadline handling; no reconciliation writes on GET.
- [x] Moved shared consistent-read transaction helper into listing.transaction.ts and kept availability operations in a dedicated service.
- [x] Added real PostgreSQL availability and physical-return tests.

### 7.7 — Manual blocked dates and concurrency

- [x] Implemented PUT blocks and DELETE blocks using future-only IST dates, a 365-day horizon and a maximum 90-day inclusive range.
- [x] Reused pessimistic listing locks, fresh state/clock reads and effective deadline reconciliation.
- [x] Implemented atomic set-union block insertion and whole-range rejection on conflicting reservations.
- [x] Rejected overlapping pending requests with LENDER_BLOCKED, cleared contacts and unique outbox intents in the same transaction.
- [x] Made block/unblock operations idempotent; removal affects manual BLOCK claims only, never reservations.
- [x] Reused transaction outcomes and the pending-rejection query for lifecycle and block operations.
- [x] Added real PostgreSQL concurrency, conflict, boundary and authorization tests.

### 7.8 — Final regression and completion gate

- [x] Confirm marketplace/calendar consistency and paused/archived block regression checks.
- [x] Confirm full backend unit/integration suite, application/test type checking, lint and production build.
- [x] Confirm existing frontend authentication regression tests, lint and production build.
- [x] Developer reported completion of the final verification gate after Phase 7F.3.
- [ ] Record exact backend test totals and Git commit hashes from local output when available; replace the project-source tracker with this revision. No invented counts or commit IDs.

No new database tables, migrations or architectural changes were required for Phase 7. Booking commands, approval-versus-block races, verified handover/return and notification delivery remain scheduled for later phases.

## Phase 7F — Functional Listings Frontend Integration (Day 5)

Decision: implement functional UI alongside each backend phase to exercise real API workflows. Phase 10 remains final integration and visual polishing, not the first frontend implementation. Use existing React/Tailwind/shadcn/UI, route guards, API client and CSRF infrastructure; no new dependencies or backend architecture changes for these frontend tasks.

### 7F.1 — Marketplace, detail and availability

- [x] Public /marketplace and /listings/:listingId pages with guest browsing, auth-aware navigation, cover cards, metadata, rating summary and image gallery; no private contact data.
- [x] Search, category and college selection, price and date-range filters, sort options, URL-synchronized pagination, filter reset, abortable requests and load/empty/error states.
- [x] Read-only month calendar using bounded requests and backend IST today; six contract states, overdue warning and distinct PAST/UNAVAILABLE colors.
- [x] Added listing DTOs, API wrappers and money/calendar utilities; verified inclusive dates, leap years, IST midnight and API query/metadata handling.
- [x] Identified hardcoded marketplace page limit and provided fix to use bounded URL page/limit, preserve selected limit on filter resets and refetch on limit changes. Final frontend verification reported complete.
- [x] Live API and browser verification of discovery and availability, including manually seeded images and blocked dates; no backend contract change.

### 7F.2 — Listing creation, editing and image management

- [x] Protected /listings/new and /listings/:listingId/edit routes with existing authentication/onboarding guards, ownership and archived-listing UI restrictions; backend remains authoritative.
- [x] Reusable metadata form; strict field bounds, decimal-string daily price (zero supported), nullable usage instructions and optional explicit relocation to the profile college.
- [x] Authenticated multipart creation using data JSON and ordered images; local image validation (JPEG/PNG/WebP, 5 MiB, 1–5 files), previews with object URL revocation, removal, reordering and cover selection.
- [x] Changed-field-only metadata PATCH; no request when unchanged. Gallery PUT uses retained image IDs and zero-based upload indexes, preserving existing images without reupload.
- [x] Independent metadata and gallery saves, latest authoritative response, stale-gallery recovery, duplicate submission prevention and API error feedback.
- [x] Added feature-local frontend write API tests; 61 frontend tests reported passing at this checkpoint.

### 7F.3 — Owner listing management and availability controls

- [x] Protected /my-listings route using GET /users/me/listings, URL-synchronized status filters, server-side pagination and owner navigation; archived listings remain read-only.
- [x] Publish/resume, pause and permanent archive actions with confirmation, pending-rejection counts, commitment conflict feedback and authoritative list refresh.
- [x] Reused AvailabilityCalendar within owner edit page for published/paused listings. Date inputs anchored to backend IST today; tomorrow minimum, 365-day horizon, 90-day inclusive maximum.
- [x] Manual block PUT and unblock DELETE with query parameters and no body; display added/removed-day counts, pending-rejection feedback, no-op handling and authoritative calendar refresh. No optimistic scheduling writes.
- [x] Preserved calendar precedence, especially BLOCKED versus UNAVAILABLE for paused listings; booking-driven RESERVED and PHYSICALLY_UNAVAILABLE UI workflows deferred to Phases 8 and 9.
- [x] Added owner API and boundary tests. Frontend tests grouped by feature in tests/listings/; existing auth-client regression tests preserved.

### Phase 7 final verification

- [x] User reported completion of final manual verification and backend/frontend regression checks.
- Frontend implementation report: 4 Vitest files, 77/77 tests passed; production build passed; Oxlint 0 errors and 13 non-blocking react(set-state-in-effect) warnings across fetch effects.
- Backend: regression completion reported by developer; exact final test count and output not supplied.
- Cloudinary real development smoke passed earlier; deterministic automated tests use external-service mocks.
- No new dependencies in Phase 7F; no backend/schema/migration/API contract changes from the frontend work.
- Commit and progress synchronization: final gate reported done; exact repository status and commit IDs not independently available. Keep this revision in local docs and project sources.

## Phase 8 — Booking Engine and Concurrency Control (Day 5)

Implementation and completion status reflect the developer's reported local work and Antigravity's frontend implementation reports. Local source code and final command logs were not independently executed or inspected in this chat.

### 8.1 — Booking foundation

- [x] Added feature-local booking types, strict Zod validators, privacy-safe summary/detail projections, DTO mapping and effective-status helpers.
- [x] Reused inclusive IST date utilities, bounded pagination, listing transactions, database clock, calendar/physical-availability queries and Phase 7 reconciliation.
- [x] Implemented participant-scoped authorization, role-specific action eligibility and state-dependent contact projection. Decimal amounts serialize as two-place strings; generated total is read-only.
- [x] Preserved stored versus effective status distinction, derived no-show deadline and overdue flag, and terminal state rules.

### 8.2 — Booking request creation

- [x] Implemented authenticated, onboarded POST /bookings, with trusted Origin, CSRF, bounded JSON and write/operation rate limits.
- [x] Prevented self-rental, invalid inclusive date ranges, requests beyond current listing maximum (global cap 30 days), unavailable dates and unavailable consent methods.
- [x] Acquired stable listing row lock before dependent reads; re-read authoritative listing and borrower profile and used database clock after locking. Reused reconciliation with typed transaction outcomes.
- [x] Captured explicit borrower contact selections and immutable Decimal daily-price snapshot; PostgreSQL generates total from inclusive duration.
- [x] Enforced same-borrower live overlapping pending restriction under listing lock while allowing other borrowers to request identical dates; no calendar claims for pending requests.
- [x] Calculated pending deadline as minimum of action time + 48 hours and IST midnight following start date; committed booking and BOOKING_REQUESTED intent atomically.

### 8.3 — Booking retrieval

- [x] Implemented GET /bookings and GET /bookings/:bookingId with participant-scoped access, incoming/outgoing roles, effective-status/overdue/history filters and bounded pagination.
- [x] Filtered before pagination in database; consistent read snapshot, deterministic createdAt/id ordering, limit-plus-one hasNext metadata and bounded relational projections.
- [x] Derived effective expiry without writes or dependence on background worker timeliness. Preserved access to booking history even when listing is paused or archived.
- [x] Returned only consented other-party snapshots in detail for effectively CONFIRMED/ACTIVE bookings; no private contacts in summary, unrelated detail or expired/terminal records.
- [x] Returned advisory allowedActions for Phase 8 operations; future lifecycle/review actions remain for later phases.

### 8.4 — Booking approval and exclusive reservations

- [x] Implemented lender-only POST /bookings/:bookingId/approve using READ COMMITTED, stable listing lock, fresh reads, ordered participant profile locks and database time.
- [x] Reconciled stale pending requests and no-shows; revalidated listing status, effective state, dates, claims, current-day physical availability and borrower consent against current profile.
- [x] Captured selected lender contacts without replacing original quote or originally valid duration following listing edits.
- [x] Inserted every inclusive reservation claim, confirmed booking, rejected overlapping live pending requests, cleared rejected contact snapshots and enqueued required outbox intents atomically.
- [x] Preserved native calendar claim primary key and separate one-ACTIVE-per-listing partial unique index; no skipped reservation insertions.
- [x] Handled repeated confirmed approval without recapturing consent or duplicating notifications; competing auto-rejection mapped to BOOKING_CONFLICT.
- [x] Added narrow recognition of named calendar uniqueness violation (PostgreSQL 23505 via Prisma adapter error), rollback and reconciliation handling without blindly retrying approval.

### 8.5 — Rejection and cancellation

- [x] Implemented POST /bookings/:bookingId/reject and /cancel with role-specific state transitions, optional pending reason and mandatory nonblank confirmed cancellation reason (maximum 500 characters).
- [x] Reused listing-first locking, deadline reconciliation and typed business outcomes. Preserved actor-specific idempotency and terminal-state invariants.
- [x] Atomically cleared contact snapshots, released scoped confirmed reservation claims and inserted required rejection/cancellation outbox intents; pending cancellation creates no reservation.
- [x] Kept ACTIVE cancellation prohibited; return belongs to Phase 9.

### 8.6 — Real PostgreSQL concurrency and integration testing

- [x] Covered competing overlapping/non-overlapping approvals, same-borrower concurrent request creation and different borrowers requesting identical dates.
- [x] Verified approval versus blocking, pause/archive, deadline expiry, contact-profile updates, cancellation and no-show reconciliation.
- [x] Used deterministic transaction barriers and PostgreSQL lock observations for race tests rather than relying solely on arbitrary delays.
- [x] Tested atomic rollback, duplicate notification prevention, actor-specific idempotency, privacy, overdue semantics and native calendar/ACTIVE uniqueness enforcement.
- [x] Covered HTTP authentication, onboarding, trusted Origin/CSRF and participant/role authorization with real integration fixtures.
- [x] Developer reported booking integration verification complete. Exact final backend test count and full command output not supplied; do not treat projected counts as observed results.
- [ ] Follow up on the previously observed pg concurrent-client-query deprecation warning (pg 9 compatibility); trace origin and avoid concurrent queries on one transaction client. Final warning status not supplied.

### 8.7 — Functional booking frontend

#### 8.7.1 — Booking creation

- [x] Added booking DTOs, utilities and type-safe API wrappers for all six endpoints; reused shared auth/CSRF API client and existing calendar.
- [x] Added request form to non-owner published listing detail, guest/onboarding prompts, inclusive IST date and max-duration validation, authoritative availability range checks with abort/sequence guards.
- [x] Used BigInt integer-paise estimates, strict payload construction and explicit unchecked consent selections; actual server quote is authoritative.
- [x] Prevented duplicate submission and automatic replay of ambiguous writes; refreshed availability after creation/conflicts.
- [x] Frontend report: 107/107 tests; build passed, zero lint errors and 14 non-blocking React effect warnings.

#### 8.7.2 — Booking retrieval

- [x] Added protected onboarded /bookings and /bookings/:bookingId, navigation and dashboard links.
- [x] Implemented URL-synchronized incoming/outgoing/all tabs, compatible status/overdue/history filters, server pagination and stale-response guards.
- [x] Implemented summary cards and detail with immutable quote, IST dates/timestamps, lifecycle/closure metadata, retained listing summary and privacy-gated validated mailto/tel links.
- [x] Cleared old booking/contact data on booking or session changes; no separate public listing request needed for paused/archived records.
- [x] Connected request creation redirect to detail and outgoing-bookings recovery for ambiguous creation.
- [x] Frontend report: 115/115 tests; build passed, zero lint errors and 16 non-blocking React effect warnings.

#### 8.7.3 — Booking actions

- [x] Added approve/reject/cancel panel driven by backend allowedActions; consent selection, cancellation reason presets and required/optional reason validation.
- [x] Added confirmation dialogs, single-flight mutation protection, authoritative returned detail application, refresh recovery and verification-required lock after stale/conflicting/ambiguous outcomes.
- [x] Cleared contacts/actions on closure; no optimistic writes or arbitrary mutation replay; listing availability fetched afresh on return.
- [x] Frontend report: 126/126 tests in six files (8 auth-client, 5 listing-write API, 23 listings API, 41 listing utilities, 22 booking API, 27 booking utilities). Production build including TypeScript passed; Oxlint zero errors, 18 non-blocking react(set-state-in-effect) warnings.
- [x] No backend/schema/migration/dependency changes reported from Phase 8 frontend work.

### 8.8 — Final regression and manual verification

- [x] Developer reported final backend/frontend automated regression and manual end-to-end verification complete.
- [x] Verification checklist included two-account creation, pending non-reservation, approval, consented contact visibility, calendar reservation, confirmed cancellation/release, rejection, pending cancellation, block/pause interactions, navigation and existing listing/authentication regression.
- [x] Phase 8 declared complete by developer.
- [ ] Record exact final backend test totals and commit IDs when local output is available; confirm final Phase 8 Git commit and synchronize this revision with local docs and project sources. Last explicit frontend report is 126/126; final full-regression command output not supplied.

No new database tables or schema redesign were required. Booking approval/reservation and physical possession remain separate. Outbox intents are written now; worker delivery, reminders and reviews remain Phase 11. Handover, return and verification code endpoints remain Phase 9.

## Implemented API Surface through Phase 8

All application routes are under /api/v1 unless otherwise noted.

| Method | Path                               | Purpose                                             |
| ------ | ---------------------------------- | --------------------------------------------------- |
| GET    | /health/live                       | Liveness (unversioned)                              |
| GET    | /health/ready                      | Database/schema readiness (unversioned)             |
| GET    | /auth/google                       | Start Google OAuth                                  |
| GET    | /auth/google/callback              | Validate callback and establish application session |
| GET    | /auth/session                      | Read-only session probe                             |
| POST   | /auth/refresh                      | Rotate refresh generation                           |
| POST   | /auth/logout                       | Revoke current family and clear cookies             |
| GET    | /users/me                          | Private current profile                             |
| PATCH  | /users/me                          | Profile update and onboarding                       |
| GET    | /colleges                          | Searchable paginated college directory              |
| GET    | /categories                        | Seeded marketplace categories                       |
| GET    | /listings                          | Marketplace discovery                               |
| GET    | /listings/\:listingId              | Public or owner-visible listing detail              |
| POST   | /listings                          | Create and publish listing with images              |
| PATCH  | /listings/\:listingId              | Update listing metadata                             |
| PUT    | /listings/\:listingId/images       | Replace ordered image gallery                       |
| GET    | /users/me/listings                 | Owner-specific listings                             |
| PATCH  | /listings/\:listingId/status       | Publish, pause or archive                           |
| GET    | /listings/\:listingId/availability | Inclusive IST availability calendar                 |
| PUT    | /listings/\:listingId/blocks       | Add manual block days                               |
| DELETE | /listings/\:listingId/blocks       | Remove manual block days                            |
| POST   | /bookings                          | Create pending rental request                       |
| GET    | /bookings                          | Participant booking lists and history               |
| GET    | /bookings/:bookingId               | Participant booking detail                          |
| POST   | /bookings/:bookingId/approve       | Confirm and atomically reserve available dates      |
| POST   | /bookings/:bookingId/reject        | Lender rejects pending request                      |
| POST   | /bookings/:bookingId/cancel        | Permitted participant cancels booking               |

The finalized API_CONTRACTS.md remains authoritative. No changes to the canonical database schema or migrations were required in Phases 6–8.

## Reusable Backend Conventions for Phase 9

- Maintain feature-local routes, controllers, services, repositories, validators and middleware.
- Use request IDs, centralized API responses/errors, route-level bounded parsers and strict Zod validation.
- Authenticate and require onboarding before protected marketplace operations; enforce ownership/resource authorization in services. For unsafe cookie-authenticated requests apply exact Origin and signed session-bound CSRF validation before business mutation.
- Apply global IP and authenticated user/operation rate limits from API_CONTRACTS.md. Authentication is not an IP identity mechanism.
- Use the shared Prisma client for routine operations and the same transaction client for every participating repository. Configure transaction-local limits, acquire the relevant database lock, then make fresh reads and database-clock deadline checks.
- Preserve all custom PostgreSQL constraints, partial/expression indexes, calendar claims and booking state invariants. No external network calls under database locks.
- Continue real PostgreSQL integration tests, including deliberately concurrent operations; maintain test database isolation.
- Use same-origin frontend API requests; automatically retry only eligible authentication rejections before business writes, not arbitrary mutation failures.

## Open Implementation Notes and Deferred Work

- Production proxy trust, TLS/Secure-cookie behavior and real production Google callback still require deployment-specific configuration and smoke tests.
- Generic rate limiting is best-effort, in-process, bounded and reset on restart. No Redis or distributed cache is required for MVP.
- Refresh coordination uses Web Locks where available; unsupported browsers can only coalesce within one tab. Strict database reuse detection remains authoritative and may require re-login. Broadcast notifications and refresh-failure blocking are in-memory, not durable across reloads/crashes.
- Already transmitted refresh operations are allowed to settle before logout revocation; queued refreshes/retries are invalidated. Ambiguous network failures are not blindly replayed.
- Implement bounded expired-session family/token-history cleanup in the background worker; retain consumed hashes until session expiry.
- Cloudinary development smoke passed per developer; production configuration and least-privilege credentials remain to verify. Configure transactional email in Phase 11.
- Keep readiness migration requirements synchronized with future schema changes.
- Preserve canonical custom migration SQL; never use db push for production.
- Verification-code lifecycle, handover/return, reviews, dashboard summary, background worker/outbox delivery and reminders remain to be implemented and tested. Booking and listing transactional outbox intents already exist.
- Phase 10: complete UI/UX audit; hide raw booking/listing UUIDs, internal error codes, enum values and unnecessary implementation metadata from user-facing views (retain route identifiers internally). Improve readable status/reason labels, navigation, responsive layouts and actual user workflows. Review 18 reported non-blocking React effect lint warnings.
- OpenAPI documentation, production least privilege, Docker packaging, CI/CD, deployment and final repository cleanup remain pending. Use meaningful comments explaining engineering decisions, genuine Git history and a reproducible README; remove debug logs, unused imports and redundant abstractions without weakening correctness. Target deployment by 2027-01-01, subject to verification and available time.

## Next Development Work — Phase 9

1. Inspect existing verification-code schema, migration constraints, environment secret, booking module, transaction/reconciliation helpers and physical availability queries. Implement feature-local code foundation with Node.js crypto only; no external OTP library or delivery service.
2. Implement borrower-generated HANDOVER code and lender verification: effective CONFIRMED, inclusive scheduled IST dates, no other ACTIVE booking, no actual return on current IST day. Consume code and transition ACTIVE atomically.
3. Implement lender-generated RETURN code and borrower verification: ACTIVE including overdue, regardless of scheduled due date or listing pause. Consume code, transition COMPLETED, set actualReturnAt/closedAt, clear contacts and release only this booking's reservation claims after actual IST return day, atomically. Preserve historic claims and original quote.
4. Follow API_CONTRACTS.md section 9: six-digit string from CSPRNG, operation/booking/generation-scoped HMAC-SHA256 with existing independent secret, constant-time comparison, 10-minute exclusive expiry, 60-second cooldown, five eligible failed guesses per generation, 15 per operation per fixed 24-hour window across regenerations. Persist eligible failures via typed transaction outcomes; no counters for unauthorized/ineligible/malformed attempts. Never store/log plaintext or return it in GET. Preserve lock order and native ACTIVE uniqueness.
5. Extend allowedActions for handover/return and verify current-day physical restrictions and effective overdue/no-show behavior. Retain subsequent confirmed reservations when another booking is overdue; no automatic extension or same-day turnover.
6. Incrementally test crypto, role/state/expiry/cooldown/budget boundaries, replay, concurrent verification, ACTIVE uniqueness, early/late return, rollback, contact privacy and calendar behavior with real PostgreSQL.
7. Implement only essential verification frontend after backend verification. Display generated plaintext transiently to authorized actor; clear it on navigation/session/state change and expiry; never persist/log. Reuse existing mutation safety, booking details and auth utilities; no external code delivery, review flow or final polish.
8. Run regression, manual two-account end-to-end verification, update tracker and commit. Phase 10 is final frontend integration and UI/UX polishing; Phase 11 handles review/notification/background jobs.

Keep implementations concise, readable and interview-ready. Reuse existing infrastructure and avoid unnecessary refactoring or dependencies. Do not sacrifice security, database constraints or concurrency correctness for shorter code.

## Source of Truth

- REQUIREMENTS.md v1.1
- ARCHITECTURE.md v1.2
- DATABASE_DESIGN.md v1.1
- API_CONTRACTS.md v1.0

Update this tracker after each implementation step. Keep finalized technical decisions version-controlled and synchronize major phase checkpoints with project sources.

