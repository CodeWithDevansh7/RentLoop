# RentLoop — REST API Design & Contracts

**Version:** 1.0 | **Status:** Phase 4 specification baseline; ready for initialization | **Date:** 2026-12-24  
**Sources of truth:** REQUIREMENTS.md v1.1, ARCHITECTURE.md v1.2, DATABASE_DESIGN.md v1.1, project instructions (latest approved Prisma decision takes precedence over older raw-pg instruction).  
**Deadline:** 7–8 development days. No backend implementation or live API tests performed during this phase.

## 1. Design goals and conventions

Use Express, TypeScript, Zod, Prisma Client and PostgreSQL (Prisma Migrate + reviewed custom SQL). Modular monolith. REST JSON over HTTPS, same-origin SPA/API in production, Vite proxy in development. The API is the sole public application interface; Cloudinary/email are backend dependencies. No Redis, queue service, payment, chat, admin, favourites or AI endpoints in MVP.

- Base path `/api/v1`; all paths in this document are relative to that prefix, except `/health/live` and `/health/ready`. Lowercase plural nouns, kebab-case route segments, camelCase JSON, snake_case database mapping. UUID path IDs except category slugs. Never accept user/owner/borrower IDs from a write body. Derive actor from authenticated session. A single user may have both contextual roles.
- GET reads; POST creates resources or invokes explicit domain commands; PATCH changes allowlisted mutable fields; PUT replaces an image set/adds a set of blocked days; DELETE removes blocked days only. No `PATCH booking {status}`; permitted commands enforce roles, lifecycle and invariants. No listing hard-delete. Archive is terminal. No nested endpoint merely to mirror every DB table.
- JSON Content-Type `application/json`; multipart only where defined. Reject unsupported content type with 415. Success JSON uses 200 (read/update/command), 201 (created listing, booking, review); 204 only for truly bodyless logout. Google redirects use 302/303 rather than envelopes; health uses simple status. `Location` for newly created listing/booking; review uses its listing review collection link if desired. No 202 for synchronous booking writes; email is async, not the booking itself.
- Date-only `YYYY-MM-DD` is an inclusive IST calendar label. Validate actual Gregorian date (not regex alone), no rollover or timezone suffix. UTC ISO 8601 strings for instants, e.g. `2026-12-24T10:00:00Z`. Compare deadlines using fresh DB time; today in Asia/Kolkata, not server local time. A booking is 1–30 inclusive days. Monetary values are non-negative decimal strings with exactly two fractional digits, e.g. `"35.50"`, max daily `"99999999.99"`; use Prisma Decimal/SQL, never JS float. Response totals are DB-generated read-only. Currency `INR` throughout.
- Use bounded offset pagination: `page` default 1, 1–1000; `limit` default 20, 1–50; no unbounded arrays except bounded directories/calendar. Stable tie-break by id; page 1 empty yields empty array; pages beyond results also empty. Return `hasNext` by fetching limit+1, no expensive count required. No promise of snapshot consistency across pages. Dashboard counts computed independently. Search `q` trimmed 1–100 chars, case-insensitive title substring, escape SQL wildcard meaning. Allowlist sorts, filters, duplicate query keys rejected.
- Only curated public response projections. Never serialize ORM entities directly. `Cache-Control: no-store` for private/auth/code responses and dynamic marketplace availability; static assets/media can cache. Structured `X-Request-Id` generated/validated server-side; no sensitive values in logs. No cookie/token/code/contact in URLs, logs, analytics or error payloads. Fixed app redirects only.

## 2. Envelope, errors, types and validation

All nonexceptional JSON successes:

```json
{"success":true,"data":{"id":"550e8400-e29b-41d4-a716-446655440000"}}
```

Lists: `{"success":true,"data":[...],"meta":{"page":1,"limit":20,"hasNext":false}}`. No list meta for bounded nonpaginated lists. Errors:

```json
{"success":false,"error":{"code":"BOOKING_CONFLICT","message":"Some requested dates are no longer available.","details":[]},"requestId":"req-123"}
```

`details` optional; validation details are `{field, message}` (field e.g. `body.startDate`); other errors may carry safe metadata (e.g. `retryAfterSeconds`, current effective status for authorized actors), never raw values, SQL, stack, secrets, other booking IDs or private contacts. Stable code, human-readable message; UI branches on code, not English. Response header carries request ID on all responses. `Retry-After` in seconds for time-based throttles. Centralized error middleware last; catch async errors; no blanket 200 for errors.

### 2.1 Shared error vocabulary

| HTTP | Code(s) | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_REQUEST`, `INVALID_CODE` | Malformed JSON/query/body/UUID/date; missing required input, invalid code format or eligible incorrect code |
| 401 | `AUTH_REQUIRED`, `ACCESS_TOKEN_EXPIRED`, `INVALID_SESSION`, `REFRESH_INVALID`, `REFRESH_REUSE_DETECTED` | No access credential, confirmed signed-token expiry, invalid/revoked session, failed refresh or detected reuse |
| 403 | `FORBIDDEN`, `ONBOARDING_REQUIRED`, `CSRF_INVALID`, `ORIGIN_FORBIDDEN` | Known actor lacks business permission/onboarding or unsafe request fails security checks |
| 404 | `NOT_FOUND` | Unknown/invisible resource; private booking/hidden listing cannot be enumerated by unrelated user |
| 409 | `BOOKING_CONFLICT`, `DUPLICATE_PENDING_REQUEST`, `INVALID_STATE`, `BOOKING_EXPIRED`, `LISTING_UNAVAILABLE`, `ACTIVE_RENTAL_EXISTS`, `TURNOVER_UNAVAILABLE`, `CONTACT_CHANGED`, `CONTACT_UNAVAILABLE`, `DUPLICATE_REVIEW`, `COMMITMENT_EXISTS`, `CODE_EXPIRED`, `CODE_ALREADY_USED`, `IMAGE_SET_CHANGED` | Conflict with live state; client refreshes relevant resource; no partial action |
| 413 | `PAYLOAD_TOO_LARGE` | Body/file/request exceeds limit |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Unsupported content/file encoding |
| 429 | `RATE_LIMITED`, `CODE_COOLDOWN`, `CODE_ATTEMPTS_EXHAUSTED` | Time-limited abuse/verification limits |
| 500 | `INTERNAL_ERROR` | Unexpected fault; sanitized response |
| 502 | `EXTERNAL_SERVICE_ERROR` | Synchronous external upload/OIDC exchange failure where appropriate |
| 503 | `TEMPORARILY_UNAVAILABLE` | DB/lock/transaction timeout or dependency temporarily unavailable; do not blindly replay mutation |

All endpoints inherit 400 for invalid input, 429 for throttling, 500/503 for server failure; protected endpoints inherit 401/403 (including onboarding where required), and unsafe cookie-authenticated endpoints inherit CSRF/Origin and 413/415 where applicable. Endpoint-specific expected errors listed below in addition. Unknown route returns 404; unsupported method on known route 405 + Allow if implemented consistently. For known DB constraint conflicts map by named constraint/index (Prisma P2002/23505, appropriate check/FK failures); only map expected business conflicts, unexpected integrity violation = 500 + alert. Never leak Prisma messages. Deadlock/serialization failures (P2034/40P01/40001) can be retried internally at most twice with small jitter if transaction actually rolled back; not external side effects or ambiguous commits. Lock timeout -> 503; client reads fresh state before retrying.

### 2.2 Contract shapes

Notation: `?` optional input; `| null` explicit nullable output/input. All object fields required unless marked `?`; outputs contain null for absent nullable fields. UUID and Date are strings, Instant UTC string, Money decimal string. `Page<T>` is the list envelope described above. Reject unknown write fields with strict Zod schemas, empty PATCH, duplicate enum selections, ambiguous query values; numeric query strings converted only after lexical validation (no broad coercion of empty strings, booleans etc.). Trim names/text, enforce length, reject blank required text; plain text (no HTML), render escaped on frontend. Nullable optional profile/usage fields can be cleared with null. IDs, owner and status fields are server-controlled except explicit status command. Validate references before write and handle concurrent DB constraint outcomes. JSON max 64 KiB; raw code exactly six ASCII digits (preserve leading zeros).

```text
College = {id: UUID, name: string}
Category = {id: integer, slug: string, name: string}
PublicUser = {id: UUID, name: string, avatarUrl: string|null}
Me = PublicUser & {email: string, college: College|null, phone: string|null,
  bio: string|null, department: string|null, graduationYear: integer|null,
  onboarded: boolean, createdAt: Instant, updatedAt: Instant}
Image = {id: UUID, url: string, position: integer}
RatingSummary = {average: number|null, count: integer}
ListingSummary = {id: UUID, title: string, category: Category, college: College,
  condition: LIKE_NEW|GOOD|FAIR|POOR, dailyPrice: Money, currency: "INR",
  maxRentalDays: integer, coverImage: Image, rating: RatingSummary,
  owner: PublicUser, createdAt: Instant, status: PUBLISHED|PAUSED|ARCHIVED}
ListingDetail = ListingSummary & {description: string, preferredPickupLocation: string,
  usageInstructions: string|null, images: Image[], updatedAt: Instant}
BookingSummary = {id: UUID, listing: {id: UUID, title: string, coverImage: Image|null,
  status: ListingStatus, preferredPickupLocation: string}, lender: PublicUser,
  borrower: PublicUser, myRole: LENDER|BORROWER, startDate: Date, endDate: Date,
  durationDays: integer, dailyPrice: Money, totalPrice: Money, currency: "INR",
  status: BookingStatus, overdue: boolean, createdAt: Instant, pendingExpiresAt: Instant,
  noShowExpiresAt: Instant, approvedAt: Instant|null, actualHandoverAt: Instant|null,
  actualReturnAt: Instant|null, closedAt: Instant|null, closedReason: ClosedReason|null,
  reasonDetail: string|null, cancelledBy: UUID|null}
BookingDetail = BookingSummary & {otherPartyContact: {email: string|null,
  phone: string|null}|null, allowedActions: string[], reviewed: boolean}
Review = {bookingId: UUID, author: PublicUser, rating: integer,
  comment: string|null, createdAt: Instant}
```

Booking status enum = PENDING, CONFIRMED, ACTIVE, COMPLETED, REJECTED, CANCELLED, EXPIRED. ClosedReason = MANUAL_REJECTION, BOOKING_CONFLICT, LENDER_BLOCKED, LISTING_PAUSED, LISTING_ARCHIVED, PENDING_EXPIRED, NO_SHOW, CANCELLED. Read DTO status is **effective** (PENDING now >= deadline or CONFIRMED after end day -> EXPIRED even if job delayed). Effective expired reads expose derived reason and deadline as `closedAt` until persisted reconciliation; actual persisted closure time may be later. Never modify DB on GET for reconciliation. `overdue` = ACTIVE and endDate < IST today. `noShowExpiresAt` is endDate + 1 at IST midnight (display informational for other states). Rating average rounded to one decimal for presentation, null when count=0. PublicUser does not include email, phone, Google sub or private profile data. Public review DTO may use opaque booking UUID as review identifier (not permission to fetch booking). Dashboard/booking reads never return verification HMAC or contact snapshots unrelated to caller. No immutable listing title snapshot in schema; listing fields in booking DTO reflect current retained listing; fixed dates and quoted price remain historical.

`allowedActions` computed from effective state, caller role, time, listing context, physical restrictions and review eligibility; possible APPROVE, REJECT, CANCEL, GENERATE_HANDOVER, VERIFY_HANDOVER, GENERATE_RETURN, VERIFY_RETURN, REVIEW. Advisory only: UI can hide buttons but server must re-check every action. Contact data only in detail, not list/dashboard. Generate/verify eligibility may still fail cooldown/attempt budget; client handles error.

## 3. Endpoint inventory and access levels

P = public (optional auth only for personalization); S = valid signed-in session, onboarding not needed; O = S + completed onboarding; Owner = O + listing owner; Party = O + borrower or lender; roles checked against immutable listing ownership/booking borrower. Auth-special refresh/logout detailed below. Public reads ignore an invalid optional access credential and return guest view; must never use unverified identity. All endpoints listed here have full contracts in following sections.

| Module | Method | Route | Access |
|---|---|---|---|
| Auth | GET | /auth/google | P (redirect) |
| Auth | GET | /auth/google/callback | browser-bound OAuth flow |
| Auth | GET | /auth/session | auth-special session probe |
| Auth | POST | /auth/refresh | refresh credential + CSRF |
| Auth | POST | /auth/logout | access or current refresh + CSRF |
| Users | GET | /users/me | S |
| Users | PATCH | /users/me | S |
| Catalog | GET | /colleges | P |
| Catalog | GET | /categories | P |
| Listings | GET | /listings | P |
| Listings | GET | /listings/:listingId | P (published; owner can view own hidden) |
| Listings | POST | /listings | O |
| Listings | PATCH | /listings/:listingId | Owner |
| Listings | PUT | /listings/:listingId/images | Owner |
| Listings | PATCH | /listings/:listingId/status | Owner |
| Listings | GET | /users/me/listings | O |
| Availability | GET | /listings/:listingId/availability | P (published; owner can view own hidden) |
| Availability | PUT | /listings/:listingId/blocks | Owner |
| Availability | DELETE | /listings/:listingId/blocks | Owner |
| Booking | POST | /bookings | O |
| Booking | GET | /bookings | O |
| Booking | GET | /bookings/:bookingId | Party |
| Booking | POST | /bookings/:bookingId/approve | lender |
| Booking | POST | /bookings/:bookingId/reject | lender |
| Booking | POST | /bookings/:bookingId/cancel | permitted party |
| Verification | POST | /bookings/:bookingId/handover/code | borrower |
| Verification | POST | /bookings/:bookingId/handover/verify | lender |
| Verification | POST | /bookings/:bookingId/return/code | lender |
| Verification | POST | /bookings/:bookingId/return/verify | borrower |
| Reviews | POST | /bookings/:bookingId/review | borrower |
| Reviews | GET | /listings/:listingId/reviews | P (published; owner own hidden) |
| Dashboard | GET | /dashboard | O |
| Ops | GET | /health/live (unversioned) | P minimal |
| Ops | GET | /health/ready (unversioned) | P minimal |

No separate booking history endpoint: GET /bookings filters serve incoming, outgoing, active, overdue and history. No contact endpoint: BookingDetail exposes consented values. No code GET, notification CRUD, arbitrary status updates or separate rentals. `/users/me` also acts as onboarding endpoint. Register static paths before parameterized paths.

## 4. Authentication & security contracts

### 4.1 Cookies and session mechanics

Production cookie names/attributes:

| Cookie | Value | Path | HttpOnly | Secure | SameSite | Max age |
|---|---|---|---|---|---|---|
| `rl_access` | signed application JWT | `/api/v1` | yes | yes | Lax | min(900s, session remainder) |
| `rl_refresh` | random opaque >=256-bit token | `/api/v1/auth` | yes | yes | Lax | session remainder <=604800s |
| `__Host-rl_csrf` | random nonce + HMAC bound to session ID | `/` | no | yes | Lax | session remainder |
| `rl_oauth_flow` | authenticated/confidential browser flow state (library-managed short-lived cookie) | `/api/v1/auth/google` | yes | yes | Lax | 10 min max |

No Domain attribute, host-only. Local HTTP development may use non-Secure names including `rl_csrf` (not __Host prefix); same paths and Lax; never relax production settings. Clear cookies with exact name/path and matching attributes. Auth cookie signing keys, CSRF HMAC key, verification HMAC key separate server secrets. JWT fixed allowlisted algorithm, issuer, audience, exp, sub=userId, sid=sessionId; validate signature before interpreting expiry; never trust decoded JWT alone. Each access expiry capped by 7-day absolute session deadline; refresh never extends it. Store only SHA-256 hashes of opaque tokens, current and consumed generations until session expiry. Google credentials not stored; Google identity `sub`, not email, is unique key. Access auth checks session and user from PostgreSQL on every protected request; no session cache in MVP. Revocation applies next authorization check, not retroactively to already authorized in-flight work.

CSRF: all unsafe methods require Origin exactly configured public origin (including scheme/port) and header `X-CSRF-Token` matching readable CSRF cookie, validated using constant-time HMAC over unique session ID + random nonce (unambiguous length encoding). No CSRF token in URL. Session-bound stable CSRF cookie across refresh (new session gets new token). Reject missing/null/untrusted Origin; no wildcard CORS with credentials. Same-origin browser requests via Vite proxy locally. Refresh/logout bind CSRF to session derived from refresh hash or valid access, including expired access case. Reject mixed mismatched session credentials rather than switching families. For expired/missing session no authenticated mutation; clear stale cookies only after appropriate Origin guard on unsafe auth calls. OAuth callback uses one-time state/nonce/PKCE rather than custom CSRF header. Cookies mitigate token exfiltration but not all XSS; use CSP/security headers, output encoding, no unsafe HTML, dependency hygiene; no major token secrets in frontend. Validate proxy trust narrowly, never trust arbitrary forwarded headers.

### 4.2 Endpoint contracts

**GET /auth/google — begin Google sign-in**  
Auth: P. Query/body: none; reject arbitrary redirect targets. Rate limit. Generate unpredictable state, nonce, PKCE S256 verifier/challenge via maintained OIDC client; protect flow data in short-lived authenticated/confidential browser cookie, bind to browser; fixed registered callback URI. Redirect 302 to Google with scope `openid email profile`, no offline Google access. No user write. Failure: 503/502 or fixed UI error redirect if provider unavailable; response `no-store`. This protocol-defined GET is not a normal state mutation.

**GET /auth/google/callback — complete OIDC**  
Auth: valid initiating flow cookie; query exactly supported provider parameters (`code` + `state` or `error` + `state`, plus provider standard metadata as parsed by library), no body. Validate one-time flow state, nonce, PKCE exchange, ID token issuer/audience/signature/expiry, stable sub, verified email. Consume flow cookie on success/failure; code exchange one-use. Reject missing/mismatched state or denied consent; fixed redirect `/login?error=oauth_failed` (generic allowlisted error, no provider payload/referrer leakage). On successful validation, atomic google_sub upsert (only Google identity fields updated) + session creation + refresh generation 1; commit then set cookies and 303 redirect `/onboarding` if college null else `/dashboard`. If DB write fails no new tokens. Do exchange outside DB transaction; never log callback query. On re-login, new independent session; old sessions expire/revoke independently; no email-based account merge. 302/303 no JSON; provider failure generic UI redirect.

**GET /auth/session — browser bootstrap / expiry probe**  
Auth-special; query/body none. If valid access and active session: 200 `{state:"AUTHENTICATED",accessExpiresAt:Instant,sessionExpiresAt:Instant,onboarded:boolean}`. If access missing/expired and current unconsumed refresh identifies active session: 200 `{state:"REFRESH_REQUIRED",accessExpiresAt:null,sessionExpiresAt:Instant,onboarded:boolean}`. This is read-only, never rotate/revoke or mint cookies, only validates refresh for probe. If missing/invalid/revoked/expired credentials or mismatched session -> 401 AUTH_REQUIRED/INVALID_SESSION. Consumed refresh alone does not revoke on GET; 401 INVALID_SESSION, login required; replay detection on actual refresh POST. No raw token or session ID returned. Avoid optional-auth treating expired cookie as guest on this endpoint. This solves reload after browser removed its expired 15-min cookie without refreshing blindly on every 401.

**POST /auth/refresh — rotate application refresh**  
Auth: current/known refresh cookie, CSRF header + Origin; no access required, no query/body (empty JSON allowed). Hash presented credential; identify session; check CSRF bound to that session before action. Lock session row FOR UPDATE, fresh reread token/session and DB clock. If current unconsumed valid generation, mark consumed, insert next hash with same absolute expiry; commit; then set new access and refresh cookies; 200 `{accessExpiresAt:Instant,sessionExpiresAt:Instant}`. CSRF stays session-bound. If known consumed token presented to active session with valid CSRF, revoke session family TOKEN_REUSE, **commit**, then clear cookies and 401 REFRESH_REUSE_DETECTED. Unknown token 401 REFRESH_INVALID without revoking any family; expired/revoked session 401 INVALID_SESSION. Invalid Origin/CSRF 403 without rotation/revocation. 429 on throttle; no duplicate tolerance/grace period. Only presented valid session's family revoked; other device sessions unaffected. Never return JWT/refresh plaintext in JSON.

**POST /auth/logout — revoke current session**  
Auth: valid access session or current valid refresh if access expired/missing; Origin/CSRF required for any session revocation. No query/body. Identify correct session, lock and recheck; revoke with LOGOUT then commit, clear all app session/CSRF cookies, 204. If session already revoked/expired/missing, allow 204 clearing stale cookies after exact Origin check; no DB mutation with unknown token. If still active but CSRF fails, 403 and no revocation/cookie clearing. If only consumed refresh credential present, do not treat as legitimate logout authentication; return 401 INVALID_SESSION after Origin check (client returns to login). No Google logout, no logout-all-devices API. Repeated logout with cleared cookies is a no-op.

### 4.3 Frontend refresh sequence and middleware

```mermaid
sequenceDiagram
 participant SPA
 participant API
 participant DB
 SPA->>API: GET /auth/session (bootstrap)
 API->>DB: Validate session/credentials
 API-->>SPA: AUTHENTICATED or REFRESH_REQUIRED
 SPA->>API: Protected request
 API-->>SPA: 401 access expired/missing (before writes)
 SPA->>API: Single-flight refresh with CSRF
 API->>DB: Lock session, consume old, insert new
 API-->>SPA: New HttpOnly cookies
 SPA->>API: Retry original request once
```

Use one shared frontend fetch wrapper, credentials same-origin, CSRF header on unsafe calls. On valid JWT expiry, or missing access after a successful REFRESH_REQUIRED probe, try refresh once. For concurrent tabs use origin-scoped coordination (Web Locks where supported, BroadcastChannel notification; after acquiring lock probe whether refresh already completed), in-tab promise coalescing. Never send a second refresh just because a response was lost; fail closed/re-login on ambiguous rotation or refresh failure. Only retry original request if rejected by auth middleware before business writes; never automatically retry 403, arbitrary 409 or transport-timeout mutation. No refresh recursion on auth routes. If CSRF cookie missing, re-login rather than adding recovery API; do not persist tokens in browser storage. No refresh on revoked/invalid access session or arbitrary authorization failure. Abort pending refresh/retries at logout; session check and server revocation win on next authorization.

Middleware sequence for protected business routes: request ID + safe logging/headers -> coarse IP limit -> cookie parse -> authenticate and check active session/user -> onboarding guard -> unsafe Origin/CSRF -> per-user/route throttle -> bounded body/multipart parser and Zod -> controller -> service-level resource authorization and transaction -> error middleware. For public GET optional auth is only personalization. For auth callbacks/refresh/logout use special flow middleware. For reads check visibility/participation server-side. For mutations re-read resource and role under listing lock (not rely on prior controller checks); unknown or unrelated private resources -> 404; known visible listing but nonowner write or wrong role within own booking -> 403. Never trust IDs in UI or assume UUID secrecy.

## 5. Users, onboarding and catalog

**GET /users/me** — current private profile. S; no params/body. 200 Me. Auth-required errors only. Never accept another user ID; onboarding incomplete allowed. Profile email/name come from Google and cannot be edited directly; avatar from validated Google profile (optional). Phone is optional/unverified, not authentication.

**PATCH /users/me** — complete onboarding or change optional profile. S, CSRF. No query. JSON `{collegeId?:UUID, collegeName?:string, phone?:string|null, bio?:string|null, department?:string|null, graduationYear?:integer|null}`. Exactly one college selection field if choosing/changing college; require one if not onboarded; do not allow null college after onboarding. `collegeName` trimmed 1–160 chars, case-insensitive normalized safe upsert (no claim of institutional verification); existing `collegeId` must exist. Phone E.164-like `^\+[1-9][0-9]{6,14}$` (no OTP); bio <=500, department <=100, graduationYear 1900–2200 (reasonable input), null clears. Reject Google identity edits, unknown keys, empty body. 200 updated Me; 404 NOT_FOUND on nonexistent college. Atomic college upsert + profile update; explicitly set updatedAt. Changing profile college does not silently alter listing college. Contact changes do not rewrite booked consent snapshots. Pending borrower changed selected values => cannot approve; cancel and make a new request. If user wants to withdraw pending consent, cancel pending booking. Confirmed chosen snapshots stay until closure, with pre-handover cancellation permitted; active cannot cancel. UI explains consent before submission; no global contact permission or consent-toggle DB column in baseline.

**GET /colleges** — search college directory. P; query `q?` 1–100 chars, `page?`, `limit?`; no body. 200 Page<College>, order normalized name then id; empty result allows entering collegeName at onboarding. No separate public create-college route. No private profile fields.

**GET /categories** — list seeded taxonomy. P; no params/body. 200 Category[] ordered by seed id. Exactly the seven categories in DB design; API accepts `categorySlug` not raw FK in listing writes/filters. No create/edit categories.

## 6. Listings, discovery and media

### 6.1 Public and owner reads

**GET /listings** — browse marketplace. P, optional valid auth. No body. Query:

| Parameter | Validation/default |
|---|---|
| q? | title substring, trimmed 1–100 |
| category? | one seeded category slug |
| collegeId? | UUID; exact filter |
| minPrice?, maxPrice? | Money, min <= max; inclusive |
| startDate?, endDate? | both or neither; valid inclusive range 1–30 days, start >= IST today |
| sort? | `newest` default, `price_asc`, `price_desc` |
| page?, limit? | standard pagination |

200 Page<ListingSummary>. Published only. Signed-in onboarded user's college first when no explicit college filter for default newest sort; then createdAt DESC, id DESC. Explicit price sort is global (price ASC/DESC, id ASC/DESC) so sorting behaves as advertised; college filter remains exact. Guests newest globally. A valid but unknown college filter produces empty page, invalid category slug 400. Date filters include duration <= listing.maxRentalDays, no effective claims, and known current-day physical restrictions. Pending not a claim; ignore stale confirmed no-show claims; no guarantee of future physical possession. No list of other people's bookings, phone or email. Use bounded batched image/rating projections; avoid N+1, aggregate ratings separately from image join. No stored availability boolean.

**GET /listings/:listingId** — detail. P or authenticated owner. Path UUID; no query/body. 200 ListingDetail; published visible to all, own paused/archived visible to owner, absent/unrelated hidden -> 404. Booking participants access retained listing summary via booking detail even when listing paused/archived, not private owner API. Explicit status on detail; no private contact (even if participants — get booking). Calendar via dedicated endpoint.

**GET /users/me/listings** — owner's listings incl. archive. O; query `status?` one listing state, standard page/limit, newest then id DESC; no body. 200 Page<ListingSummary>; no arbitrary user ID. Owner can open details and manage permitted states.

### 6.2 Listing writes

Shared `ListingFields`:

```json
{"title":"Casio scientific calculator","description":"Functional, includes case.","categorySlug":"calculators-instruments","condition":"GOOD","dailyPrice":"35.50","preferredPickupLocation":"Main college library entrance","usageInstructions":"Keep in protective case","maxRentalDays":7}
```

Required title 1–120, description 1–2000, valid categorySlug, condition enum, Money string, preferredPickupLocation 1–250 (public campus meeting location; no private home address encourage by UI). usageInstructions optional nullable <=1000; maxRentalDays optional integer 1–30 default 30. No id, ownerId, collegeId, status, image URLs or rating in creation payload. College captured from authenticated user's current profile. Each listing is one physical item.

**POST /listings** — create and publish listing with 1–5 images. O + CSRF; multipart/form-data, `data` one JSON string with ListingFields, `images` repeated files ordered first = cover. No query. Validate before external upload; ensure current user onboarded; upload via backend to Cloudinary with generated safe public IDs, record only trusted returned URL/public ID. Then transaction inserts listing (PUBLISHED) and 1–5 contiguous images. 201 ListingDetail + Location `/api/v1/listings/{id}`. External error 502; file invalid 400/413/415. If upload/persist fails, delete any newly uploaded images best effort outside tx. Never publish partial gallery. No general request idempotency store: client disable double submit; transport ambiguity check own listings, do not blindly recreate.

**PATCH /listings/:listingId** — edit listing metadata. Owner + CSRF. JSON partial ListingFields (not status/images) plus `useProfileCollege?: true` (explicitly relocate to current profile college; may not pass arbitrary collegeId). At least one change field. 200 ListingDetail, 404 missing, 403 nonowner if known visible, 409 INVALID_STATE archived or COMMITMENT_EXISTS on material change with confirmed/active commitment. Take listing lock, reconcile deadlines; immutable owner; protect material changes including title, description, condition, pickup, usage instructions that affect commitment, and college when confirmed/active present. Price and max changes affect new requests only: existing PENDING and CONFIRMED quotes/duration honored even if max shrinks. For MVP, material edits while PENDING-only are allowed except misleading identity changes (use archive/new listing if item identity changes); UI borrower can cancel pending. Same-value patch no-op; server revalidates category and updatedAt on writes. Existing listing college doesn't automatically follow profile.

**PUT /listings/:listingId/images** — replace ordered gallery (retain/reorder/add/remove). Owner + CSRF. multipart `data` JSON `{order:[{imageId:UUID}|{uploadIndex:integer}]}` and `images` files (0–5). `order` length 1–5; distinct existing image IDs from same listing, each new file referenced once via zero-based index (all indexes in range; exactly once). Full desired final order, first cover. No arbitrary URLs or unscoped upload endpoint. Validate ownership/eligible state before uploads; after upload lock listing, reconcile and re-read image IDs; archived -> 409 INVALID_STATE; stale/non-retained existing IDs -> 409 IMAGE_SET_CHANGED (don't reveal other listing media). Update final positions atomically via deferred named unique constraint or delete/reinsert appropriate records; ensure 1–5 contiguous, preserve retained IDs where possible. Delete removed Cloudinary assets after commit, clean new uploads on failure; no network inside locks. 200 ListingDetail. 400/413/415 invalid files/plan; 502 upload failure. Image edits must not misrepresent agreed item; no transactional way to prove visual identity, UI warns. Repeating retained-only same order is no-op; repeating actual upload can create fresh assets, so read current listing on ambiguous response. Concurrent conflicting full replacements use last committed valid plan; stale retained IDs fail.

**PATCH /listings/:listingId/status** — publish/resume, pause, archive. Owner + CSRF. JSON `{status:"PUBLISHED"|"PAUSED"|"ARCHIVED"}`. 200 `{listing:ListingDetail,rejectedPendingCount:integer}` (count only from this action, 0 on no-op). 409 INVALID_STATE for archive -> other state; 409 COMMITMENT_EXISTS if archive has effective CONFIRMED or ACTIVE. Under listing lock reconcile expiries; same state no-op; pause/archive atomically reject all remaining PENDING, clear contacts and insert outbox intents with LISTING_PAUSED or LISTING_ARCHIVED. Pause preserves confirmed and active commitments; resume does not resurrect pending. Archive retains history and images, no hard deletion. PUBLISHED <-> PAUSED, either -> ARCHIVED terminal. No arbitrary owner transfers.

### 6.3 Media limits

Allow JPEG, PNG, WebP (validate actual signature/decodability, not extension/MIME claim; reject SVG, video, animated content). Per-file <=5 MiB, <=5 files, aggregate <=25 MiB files plus bounded multipart metadata (64 KiB). Limit parts, filenames ignored, avoid unbounded memory; stream or temp files with cleanup; cap decoded dimensions/pixels (e.g. 4096px max each dimension), Cloudinary image-only resource type, random safe identifiers, no remote user URLs; strip metadata where practical. Validate before initiating uploads and authorize before multipart parsing where possible; secure provider keys and timeouts. Store HTTPS URL only from provider and private server-side public ID. No uploaded binary in DB. External cleanup is best effort; orphaned assets possible after crash — log sanitized identifiers, manual cleanup for demo; no claim of distributed ACID.

## 7. Availability and personal blocked dates

**GET /listings/:listingId/availability** — bounded calendar. P (published) or owner of own hidden listing. Query `startDate`, `endDate` required; valid inclusive range 1–90 days (may query recent historical days, limit range only); no body. 200:

```json
{"success":true,"data":{"listingId":"550e8400-e29b-41d4-a716-446655440000","startDate":"2026-12-25","endDate":"2026-12-27","today":"2026-12-24","timeZone":"Asia/Kolkata","listingStatus":"PUBLISHED","days":[{"date":"2026-12-25","state":"AVAILABLE"},{"date":"2026-12-26","state":"RESERVED"},{"date":"2026-12-27","state":"BLOCKED"}],"currentlyOverdue":false}}
```

Per-day states: `PAST` for dates before today; owner may still see historical booked/blocked dates via own history, no booking IDs in calendar. `RESERVED` effective claims (incl. completed occupancy today), `BLOCKED` owner blocks, `PHYSICALLY_UNAVAILABLE` today if another ACTIVE exists or actual return today without already reserved/blocked claim, `AVAILABLE` otherwise when published; `UNAVAILABLE` unclaimed future day if hidden to owner. Precedence PAST > RESERVED/BLOCKED > physical > listing availability. Pending never reserves. Stale no-show ignored on read (derive expiry without mutating). `currentlyOverdue` is a non-identifying warning, no identity or booking detail. Future displayed days are scheduled availability only; may become unavailable before handover. Owner may distinguish block from reservation to manage dates. 404 unseen/missing listing. Guest account not required. No availability caching or promises.

**PUT /listings/:listingId/blocks** — add manual personal-use days (set union). Owner + CSRF. JSON `{startDate:Date,endDate:Date}`; both >= tomorrow and <= IST today+365, inclusive length <=90. No query; published/paused allowed; archived denied. 200 `{listingId,startDate,endDate,addedDays:integer,rejectedPendingCount:integer}`. 409 BOOKING_CONFLICT on overlapping effective reservation; 409 INVALID_STATE archived. Under listing lock reconcile stale deadlines, ensure no reservation in any requested day, insert all missing BLOCK days (existing BLOCK days no-op); reject overlapping live pending with LENDER_BLOCKED + cleared contacts + unique email intents in same transaction. Entire range succeeds or fails; never skip reservation to partially block; do not block current day even if available. No block group id/reason table. Duplicate request when already blocked returns addedDays=0. Example 25–27 blocks 26 too; confirmed reservation on 26 rejects whole range.

**DELETE /listings/:listingId/blocks** — remove manual days. Owner + CSRF. Query `startDate`, `endDate` same future/horizon/range limits, no body (safe interoperable DELETE contract). 200 `{listingId,startDate,endDate,removedDays:integer}`; missing block days no-op; archived -> 409 INVALID_STATE. Lock listing, reconcile, delete only claim_type=BLOCK for those days, never reservation. A range containing reserved days leaves them untouched. No resurrection of rejected requests. Both block endpoints return operation counts, not all calendar days; client refetch calendar.

## 8. Booking request and lifecycle

```mermaid
stateDiagram-v2
 [*] --> PENDING
 PENDING --> CONFIRMED: approve / reserve days
 PENDING --> REJECTED: reject / conflict / block / pause / archive
 PENDING --> CANCELLED: borrower cancel
 PENDING --> EXPIRED: deadline
 CONFIRMED --> ACTIVE: handover verify
 CONFIRMED --> CANCELLED: either party before handover
 CONFIRMED --> EXPIRED: no-show
 ACTIVE --> COMPLETED: return verify
```

Terminal states never transition again. `overdue` derives from ACTIVE + due day passed, not separate status. No extension/date edit, money/payment verification, deposit or hard delete. Booking participant contact available only in effectively CONFIRMED/ACTIVE. Query own records including listing paused/archived. Booking detail may show other party's chosen snapshot, not current unconsented profile data. Frontend constructs `mailto:`, `tel:` or WhatsApp only from validated non-null consented methods; no built-in chat; pickup actual time/location agreed externally. UI informs contact values remain shared until closure and cannot be recalled once seen.

### 8.1 Booking reads and creation

**POST /bookings** — request rental of another user's item. O + CSRF. No query. JSON:

```json
{"listingId":"550e8400-e29b-41d4-a716-446655440000","startDate":"2026-12-25","endDate":"2026-12-27","contactMethods":["EMAIL","PHONE"]}
```

`contactMethods` nonempty unique subset EMAIL/PHONE, explicit consent (no actual address/phone accepted from body); selected methods must exist on current user, email fallback if no phone. UI shows methods before confirming. Date 1–30 days inclusive, current listing max, start >= IST today; reject self-rental 403 FORBIDDEN. 201 BookingDetail, Location `/api/v1/bookings/{id}`. PENDING has null other-party contact, no claims. 404 invisible listing, 409 LISTING_UNAVAILABLE if no longer published at write recheck (if caller knew public listing, do not disclose hidden private details), BOOKING_CONFLICT (claimed or unavailable current day), DUPLICATE_PENDING_REQUEST, CONTACT_UNAVAILABLE; 400 duration/date invalid. Under listing lock reconcile, re-read authoritative state/price and borrower selected values, ensure no live overlapping pending for same borrower/listing and no claims/known physical restrictions. Compute snapshot price and generated total, deadline min(actionTime+48h, IST midnight after start), insert PENDING + BOOKING_REQUESTED outbox for lender. Different borrowers may request identical days; same borrower non-overlapping requests allowed. Never accept client total/quoted price as authoritative; display actual created quote, reflect current price at submission. Client can cancel pending if price changed; optional quote preview not additional endpoint. Duplicate pending returns 409, no new email/booking. No arbitrary exactly-once guarantee after previous request becomes terminal; query outgoing before explicit retry after ambiguous result.

**GET /bookings** — own incoming/outgoing and rental history. O; query `role?=borrower|lender|all` default all; `status?` one BookingStatus; `overdue?=true|false` (if true, only ACTIVE overdue; reject contradictory status); `history?=true|false` (true terminal states only; reject contradictory status/overdue=true); `page?`, `limit?`. No body. 200 Page<BookingSummary> ordered createdAt DESC/id DESC, each caller is borrower or listing owner; role current-to-resource, not global account. Effective expiry filters match DTO, no stale PENDING in dashboard. History terminal statuses preserved; `history=false` no history filter (all permitted). No other-party contacts in list response. No arbitrary userId filter.

**GET /bookings/:bookingId** — detail including state-dependent actions. Party. Path UUID; no query/body. 200 BookingDetail, 404 nonexistent/unrelated. Show contact only from other party selected snapshots during effective CONFIRMED/ACTIVE; PENDING, terminal and expired even before cleanup return null. Review eligibility derived. Does not return codes/counters, raw DB fields or outbox state. Authorization must not depend on listing published.

### 8.2 Domain commands

**POST /bookings/:bookingId/approve** — lender confirms pending. Lender only + CSRF. JSON `{contactMethods:["EMAIL"|"PHONE",...]}` nonempty unique selected available current values; no query. 200 BookingDetail. Under listing lock reconcile deadlines; fresh owner/booking, PENDING and not expired, published, request dates still valid (approval no later than pickup day), no effective claims and no known current-day physical conflict, consented borrower selected values still match current profile, capture lender chosen values. Honor original snapshot price and original valid duration despite later price/max change. Insert every scheduled claim (no ON CONFLICT DO NOTHING), transition CONFIRMED, set approvedAt, reject all other overlapping live pending with BOOKING_CONFLICT, clear their contacts and enqueue borrower notifications atomically. 404 unrelated/missing; 403 borrower trying approval; 409 BOOKING_EXPIRED, INVALID_STATE, LISTING_UNAVAILABLE, BOOKING_CONFLICT, CONTACT_CHANGED (borrower cancel/rebook), CONTACT_UNAVAILABLE. Already CONFIRMED returns existing BookingDetail 200 without recapturing consent/creating intents (valid authenticated original lender; body schema still validated); if progressed to other state return 409. A request auto-rejected by competing approval -> 409 BOOKING_CONFLICT if closedReason matches, otherwise INVALID_STATE with safe effective status. Never expose conflicting party identity.

**POST /bookings/:bookingId/reject** — lender manually rejects PENDING. Lender + CSRF. JSON `{reason?:string}` trimmed <=500 (optional, nonblank when set); no query. 200 BookingDetail. Reconcile expiry, require effective PENDING, set REJECTED/MANUAL_REJECTION, closedAt, optional reasonDetail, clear contact snapshots, insert borrower rejection intent. 409 BOOKING_EXPIRED or INVALID_STATE; repeat MANUAL_REJECTION by lender returns existing state 200 without changing reason; other terminal outcome 409. 404 unrelated, 403 wrong role. No reservation exists to release.

**POST /bookings/:bookingId/cancel** — permitted participant cancels. Party + CSRF. JSON `{reason?:string}` <=500, trimmed, nonblank required when CONFIRMED; optional PENDING. No query. UI choices emergency, obtained elsewhere, no longer needed, schedule conflict, item unavailable/damaged, other written explanation (store simple string, no new enum/column). 200 BookingDetail. Lock and reconcile; PENDING borrower only (lender use reject); CONFIRMED either party before handover and no-show expiry, must give reason. Set CANCELLED, actor/cancel time/reason, clear contacts, release all reservation days of confirmed and notify other party. Pending cancellation has no claim, no required email. ACTIVE and terminal denied. 403 wrong role, 400 missing confirmed reason, 409 BOOKING_EXPIRED/INVALID_STATE; repeated CANCELLED by original cancellation actor returns same DTO, other participant receives INVALID_STATE. No resurrection, penalties, refunds or payment operations.

### 8.3 Common transaction protocol (all listing-sensitive writes)

```mermaid
sequenceDiagram
 participant A as Request A
 participant DB as PostgreSQL
 participant B as Request B
 A->>DB: BEGIN; lock listing L FOR UPDATE
 B->>DB: BEGIN; wait on listing L
 A->>DB: fresh reads/clock; validate and claim days
 A->>DB: confirm A, reject overlaps, outbox intents
 A->>DB: COMMIT
 DB-->>B: acquire lock; re-read state
 B->>DB: conflict or no-op; no duplicate claims
```

1. Authenticate/onboarding/validate request; for mutation by booking ID, lookup immutable listing ID and verify candidate participation without leaking private records. Start interactive Prisma transaction READ COMMITTED. Acquire stable listing row lock `SELECT ... FOR UPDATE` first; dependent booking rows ascending id where needed, then verification code. Never hold auth session lock while locking listing. No global JS mutex or Redis lock. Every repository uses same `tx`, raw queries tagged/parameterized.
2. Re-read relevant rows after acquiring lock, ensure role/state, use DB `clock_timestamp()` after wait (not transaction-start `now()`), derive IST today. Reconcile stale pending and confirmed no-shows for listing with terminal state, reason, closure timestamps, cleared contacts, delete no-show reservations and insert outbox. Fresh check if substantial delay. No GET writes.
3. Validate availability: PK `(listing_id,claim_date)` is exclusive for RESERVATION/BLOCK; inclusive overlap `existing.start <= requested.end && existing.end >= requested.start`. Pending never claims. Independently check physical active and actual return today if current day affected. Handover requires no other ACTIVE regardless of dates. Same-borrower overlapping pending query under same lock. Read and write price snapshots in transaction. Apply conditional valid state updates, check rows affected, create claims/outbox together. All changes atomic; partial unique ACTIVE index independent protection.
4. Return typed outcome from transaction callback to commit expected side effects (expiry, code failure counters, reuse revocation); map to HTTP outside transaction. Throw on unexpected/SQL failure to rollback; cannot commit aborted tx. If earlier reconciliation must persist after SQL error, reconcile separately after rollback. Safe retries only known rolled-back transient errors; timeout or network ambiguity read current resource rather than repeat blind.
5. No Cloudinary, email, Google network calls under locks. On commit respond to HTTP immediately; worker handles email later. Postgres remains authoritative if worker late. Logical deadlines enforced on action, not by cron timeliness.

Example A requests Dec 25–27, B requests Dec 27–29. Both can be pending. Approval A inserts 3 claims and rejects B as part of same transaction; concurrent B waits, sees REJECTED and gets 409, not partial approval. If lender blocks Dec 27 first, both pending may be rejected; if A confirms first, block transaction fails. Two nonoverlapping approvals may succeed sequentially, unrelated listings run concurrently. Why stable row? An empty calendar query locks nothing; locking a listing works even before first booking. Why also PK? Prevents duplicate committed claim even if a future writer bypasses correct service lock; does not ensure full set/state rules by itself.

## 9. Handover and return verification

Physical acknowledgement only, not proof of payment or dispute resolution. Six digits as string (e.g. `"003815"`), random via CSPRNG, operation+booking+generation-scoped keyed HMAC-SHA-256 using server secret; constant-time comparison. Plaintext returned once to generating participant, never stored, logged, emailed or provided in booking detail. A new generation replaces old verifier and resets per-generation failures, preserves fixed-window budget. Ten-minute expiry (exclusive deadline), 60-second generation cooldown, five eligible failed guesses/generation, 15 failed guesses per operation across generations per fixed 24h window since initial generation; reset only after full window under lock, not regeneration. Budget exhaustion prohibits generation and verification until reset; no permanent lockout of return. Authorized attempts only, no counters for wrong role, malformed input, invalid lifecycle, expired/consumed challenge or rejected physical action. Wrong eligible code increments both counters and COMMIT even if 4xx. Code guess after fifth per-generation failure is blocked until regeneration (after cooldown and if budget remains); after 15 overall, wait/reset window. Add user/IP route limits; counters durable in PG. Cross-generation fixed window can allow boundary bursts; acceptable with user/IP limits. Never reveal verifier/current code via GET.

| Operation | Generate actor and state | Verify actor | Transition |
|---|---|---|---|
| HANDOVER | borrower, effective CONFIRMED within scheduled inclusive IST dates | lender | CONFIRMED -> ACTIVE |
| RETURN | lender, ACTIVE (incl. overdue) | borrower | ACTIVE -> COMPLETED |

**POST /bookings/:bookingId/handover/code** — generate handover. Borrower + CSRF; no query/body (empty object accepted). 200 `{operation:"HANDOVER",code:string,expiresAt:Instant}`. Lock/reconcile, check effective CONFIRMED and current IST day in scheduled range; check no other ACTIVE and no actual return today before offering code; check cooldown, reset/validate budget, upsert operation challenge. 403 wrong role, 404 unrelated; 409 BOOKING_EXPIRED/INVALID_STATE (including before valid dates), ACTIVE_RENTAL_EXISTS/TURNOVER_UNAVAILABLE; 429 CODE_COOLDOWN or CODE_ATTEMPTS_EXHAUSTED with retry timing (window exhaustion), no cached secret. Generation retry during cooldown does not return prior plaintext; after 60s user explicitly regenerates, old code invalid.

**POST /bookings/:bookingId/handover/verify** — lender verifies borrower code at meeting. Lender + CSRF; JSON `{code:"003815"}`, no query. 200 BookingDetail (ACTIVE, actualHandoverAt set, overdue false). Lock/reconcile, recheck effective CONFIRMED, scheduled dates, no other ACTIVE and no actual return today; validate operation eligible, unexpired current challenge, attempts, HMAC; on success consume and transition ACTIVE atomically. Partial unique ACTIVE per listing is DB backstop, not the only physical check. Wrong eligible code -> 400 INVALID_CODE, increment both counters (if limit reached, 429 CODE_ATTEMPTS_EXHAUSTED); missing/wrong operation/no challenge -> 400 INVALID_CODE generic; expired -> 409 CODE_EXPIRED; consumed/state changed -> 409 CODE_ALREADY_USED or INVALID_STATE; 429 for exhausted attempts; 409 ACTIVE_RENTAL_EXISTS/TURNOVER_UNAVAILABLE/BOOKING_EXPIRED. No attempt decrement/reset on repeated requests. Concurrent verify succeeds once; duplicate after successful handover returns 409 INVALID_STATE or CODE_ALREADY_USED, read detail to confirm. No second transition.

**POST /bookings/:bookingId/return/code** — generate return code after lender receives item. Lender + CSRF; no query/body. 200 `{operation:"RETURN",code:string,expiresAt:Instant}`. Same locked generation/cooldown/budget/role rules; requires ACTIVE, no scheduled-date restriction. 409 INVALID_STATE, 429 CODE_COOLDOWN/CODE_ATTEMPTS_EXHAUSTED, 404/403 as above; HANDOVER code cannot be reused. Generate even if listing PAUSED/overdue.

**POST /bookings/:bookingId/return/verify** — borrower verifies lender return code. Borrower + CSRF; JSON `{code:string}` exactly six digits; no query. 200 BookingDetail (COMPLETED, actualReturnAt and closedAt same action instant, contact null). Same HMAC, fail-counter, state and role handling as handover (no handover date/possession restriction on return). Consume code + COMPLETED + clear contacts + delete only reservation claims for this booking where claim_date > IST actual return date, all atomic. Preserve scheduled historic claims. No new late-day claim over subsequent reservation; actual return timestamp guard prevents same-day turnover. No price change for early/late return. 400 INVALID_CODE; 409 INVALID_STATE/CODE_EXPIRED/CODE_ALREADY_USED; 429 CODE_ATTEMPTS_EXHAUSTED. Repeated successful verification must not transition/consume again.

Example A scheduled 25–27 returns on 26: release 27, keep 25–26, next handover not on 26. A instead stays ACTIVE until 29: B confirmed 28–30 remains confirmed; handover blocked while A active and on 29 actual return day. B may collect 30, or cancel before handover; never automatically cancel/reschedule B or extend A. If no-show deadline passes, worker/action marks B EXPIRED and releases claims. Availability future days remain provisional rather than indefinite blocked.

## 10. Reviews and dashboard

**POST /bookings/:bookingId/review** — actual borrower reviews completed rental. Borrower + CSRF. JSON `{rating:integer,comment?:string|null}` rating 1–5, optional trimmed <=1000 (blank omitted/null); no query. 201 Review (and Location can point to listing review collection). Lock listing, recheck booking COMPLETED and borrower, insert review using bookingId primary key. Only one per completed booking, no self-review, lender cannot review, no review edits/deletes. 404 unrelated/unknown, 403 wrong role, 409 INVALID_STATE before completion or DUPLICATE_REVIEW (including concurrent duplicate, map PK). Identical retry still 409; detail reviewed flag plus list reviews confirms. Archived listing remains reviewable by its actual completed borrower even though public marketplace hidden. Average computed from reviews linked via completed bookings; no denormalized counter.

**GET /listings/:listingId/reviews** — published item reviews. P or owner of own hidden item. Query standard page/limit, newest by createdAt DESC, bookingId DESC; no body. 200 Page<Review> with author PublicUser (no contact), rating and comment, booking opaque identifier; 404 unknown/unrelated hidden listing. Aggregate rating shown in ListingDetail even if page empty due to pagination. No review endpoint exposing private booking.

**GET /dashboard** — private summary for current user's roles. O; no query/body. 200:

```json
{"success":true,"data":{"listingCounts":{"published":2,"paused":1,"archived":0},"incoming":{"pending":2,"confirmed":1,"active":1,"overdue":0,"history":4},"outgoing":{"pending":0,"confirmed":1,"active":0,"overdue":0,"history":2},"asOf":"2026-12-24T10:00:00Z"}}
```

Counts scoped by listing owner (incoming) or borrower (outgoing), `overdue` subset of active, `history` terminal total. Effective expiry statuses use one authoritative read instant; a single SQL read/consistent query snapshot preferred. UI loads recent cards from GET /bookings?role=... and listing cards GET /users/me/listings; no unbounded arrays, repeated private contacts, or general notification endpoint. Dashboard summary is live DB data, may differ from separately fetched list if a concurrent action occurred. No writes; no application cache.

## 11. Background notification workflows (internal, no public HTTP endpoints)

Single minute scheduler in worker from same image/codebase; bounded nonoverlapping ticks, restart rescans deadlines. Candidate selection via indexed deadlines, then invoke same listing lock + recheck service. No public `/jobs/run`, email retry or notification center. Event intents created inside business transactions; unique `(booking_id,event_type,recipient_id)` ensures retries don't duplicate intents. No raw contact/code or arbitrary email body in outbox. Transactional emails use current recipient's Google email privately for app-related notification (separate from contact sharing consent); include only necessary information/link to signed-in booking detail, no code or other party contacts.

| Business action | Intent | Recipient |
|---|---|---|
| Request created | BOOKING_REQUESTED | lender |
| Approved | BOOKING_CONFIRMED | borrower |
| Manual/automatic rejection | BOOKING_REJECTED | each affected borrower |
| Expired pending / no-show confirmed | BOOKING_EXPIRED | borrower; lender also for confirmed no-show |
| Confirmed cancellation | BOOKING_CANCELLED | other party |
| ACTIVE due date IST | RETURN_DUE | borrower |
| ACTIVE after due date IST | RETURN_OVERDUE | borrower once |

Worker scans effective PENDING deadline and CONFIRMED end dates, expires/release no-show even if API never receives next action. Due reminder only on due day while ACTIVE, skip if missed; overdue while ACTIVE only once. Recheck eligibility before send; completed reminder SKIPPED. Race after dispatch check cannot be recalled. Outbox worker transaction selects ready pending rows `FOR UPDATE SKIP LOCKED` in bounded batch (one at a time MVP), sets CLAIMED, unique claim_id, 2-min lease longer than provider timeout, increments tries, commits. Send outside DB tx, stable outbox UUID as provider idempotency key if supported. Final status update checks claim_id + CLAIMED; SENT on success; definite transient non-delivery retries with 1/2/4/8 minute bounded backoff, max five attempts; definite permanent failure/exhaustion FAILED. Expired lease or ambiguous provider timeout -> UNCERTAIN, no blind resend absent reliable provider dedup. No outbox lock held while taking listing locks. Log safe outcome/latency, no message payload/PII. Clean expired auth families in bounded batches with session lock. Email failure cannot invalidate booking; no exactly-once external delivery guarantee, dashboard is authoritative.

## 12. Rate limiting, idempotency and operational security

### 12.1 Initial rate limits (tunable, not performance guarantees)

| Scope | Starting limit |
|---|---|
| General API IP | 300/minute |
| OAuth start/callback | 30/15 min/IP each |
| Session probe | 60/minute/IP |
| Refresh/logout | 30/minute/IP and where identified 10/minute/session |
| General authenticated writes | 60/minute/user |
| Listing create/gallery upload | 10/10 min/user + file caps |
| Create booking | 15/5 min/user |
| Code generation | 10/10 min/user and 30/10 min/IP + persistent cooldown/budget |
| Code verification | 20/10 min/user and 60/10 min/IP + persistent per-code/budget |

Apply most restrictive layered limit, return 429 + Retry-After, avoid broad shared-IP throttles that punish campus NAT excessively; tune via observed traffic. MVP one API process uses bounded in-process generic rate-limit store (plus platform rate limits when available); these are best effort and reset on restart, not distributed security guarantees. Verification security counters and refresh reuse are database-persistent and cross-process. If later scaling requires distributed general limit, add appropriate shared store then, not Redis preemptively. Correct proxy trust and no IP-based identity. Limit auth/OAuth retries and upload resource usage. Detect duplicate auth cookies/invalid encodings; reject malformed token lengths. Use HTTPS/TLS only in production, environment validation, no secret in git; private Postgres network, least privilege, parameterized raw SQL, allowlisted sort, error sanitization, safe logs. Restrict trusted front-end origin, no wildcard credentials. CORS is not CSRF protection. Auth cookies no browser storage; redact Cookie, Set-Cookie, Authorization, CSRF header, OAuth code/state/query, verification code and contact from logs. Access/error logs contain route template, requestId, duration, status, sanitized error class; avoid raw multipart/JSON. Readiness DB check bounded.

### 12.2 Operation-specific retry contract

No `Idempotency-Key` API or generic idempotency DB table in MVP; don't imply exactly-once across arbitrary lost responses. Prefer semantic idempotency where possible; after ambiguous network fail read current state first.

| Operation | Retry behavior |
|---|---|
| GET reads | safe retry, values may change |
| PATCH profile/listing, retained-only image order, status | same desired state no-op; no duplicate booking effects; image uploads not globally exactly-once |
| PUT blocks / DELETE blocks | set union / remove only matching blocks; duplicates no-op; counts reflect this call |
| POST listing/create booking | create not globally idempotent; pending overlap rejects duplicate live request, check own list after ambiguous commit; never auto replay after timeout |
| approve/reject/cancel | same successful target state/actor as documented -> existing DTO; different/advanced state -> 409; no duplicate claims/outbox |
| code generation | intentional regeneration only after cooldown, plaintext not recoverable |
| code verify | consume once; duplicate success -> 409, refetch detail; failed guesses not idempotent |
| review | one per booking; duplicate -> 409 |
| refresh | strictly single-use; replay revokes family if active and valid CSRF, do not blindly retry |
| logout | active revocation once, then clear/no-op |
| worker | uniqueness + conditional state/claim updates, bounded retries; external uncertain delivery explicit |

Approval is a command, not client-driven status PATCH: setting CONFIRMED alone would bypass claim allocation and reject-other-request effects. Explicit routes make auth and state constraints inspectable and simplify frontend action buttons. Count same-value updates as no-op when practical, no need for ETags/version column in MVP. For contact consistency, read existing consent values under the listing transaction and, if necessary, lock the relevant user rows in ascending UUID after the listing lock while checking/capturing contact values (profile edit never acquires a listing lock; no session lock held at this point). This serializes concurrent profile changes with consent snapshots without global locks. Profile edits after commitment deliberately do not mutate snapshots. For all unexpected commits/transport ambiguity, read before retry; no blanket retry on 5xx.

## 13. Health and OpenAPI documentation

**GET /health/live** (unversioned) — process liveness. P, no query/body. 200 `{"status":"ok"}` if process responds; no DB/provider check or internal info. 503 `{"status":"unavailable"}` during shutdown if applicable. No auth/cookies needed.

**GET /health/ready** (unversioned) — readiness. P, no query/body. Bounded DB query and startup migration readiness condition; 200 `{"status":"ready"}` or 503 `{"status":"not_ready"}`; no internal topology, connection strings, diagnostics, version or provider keys. Liveness independent from DB; Cloudinary/email outages not readiness failures for ordinary API reads. Both no-store.

Maintain one checked-in OpenAPI 3.1 YAML or JSON under `backend/docs/openapi.yaml` (implementation phase) and use Swagger UI at `/api-docs` in development (production disabled or restricted), JSON at `/openapi.json` similarly. These are operational docs routes, not MVP domain API. Avoid writing duplicate OpenAPI/schema definitions manually where practical: Zod is runtime validation source; pick compatible Zod-to-OpenAPI library after pinning versions, generate component schemas and register route operations explicitly, or start hand-authored spec plus contract tests if tooling slows delivery. Do not postpone implementation for advanced generation. Document all paths in inventory, tag modules, unique operationId, UUID/date/date-time/decimal formats, shared enum and envelope components, paging, status and examples, multipart fields (`data` JSON string and files array; list order semantics documented), all expected error codes. `cookie` security schemes for access and refresh (`type: apiKey`, `in: cookie`, names per §4); unsafe methods require CSRF header scheme/parameter in combination (AND, not OR), refresh uses refresh+CSRF; logout special OR access+CSRF / refresh+CSRF; exact Origin documented. Auth probes/OAuth redirects use response headers and redirects, not Bearer token flows; OpenAPI cannot fully model browser cookie/session/role logic, document descriptions and verify with Supertest/browser. Public optional authentication represented as guest-or-access security, server-enforced owner/party checks documented. Swagger UI same-origin cookie handling; do not paste JWT into Swagger or expose credentials in spec. Cookies set only through OAuth flow; manually supplying Cookie header in browser not intended. Include no real secret/code/PII examples. Validate spec against OpenAPI parser in CI; run request/response contract tests on major paths, keep OpenAPI changes in same commit as route/Zod updates. No generated actual OpenAPI in Phase 4; this document is the implementation contract.

## 14. Test plan, traceability and interview notes

### Critical implementation tests (Vitest + Supertest + real PostgreSQL)

- Auth: OIDC happy/denied/mismatched-state/nonce/invalid claims, safe upsert stable sub; no tokens in JSON; correct Secure/SameSite/path/expiry cookies; CSRF missing/wrong session/Origin; expired access bootstrap; refresh 1 success, reuse revokes only matching family, unknown token never revokes; concurrent refresh failure closed; absolute expiry and logout/expired access; private access after revocation. Mock provider for automated tests, smoke test real login after deployment.
- Validation: reject unknown fields/invalid UUID/dates, inclusive midnight IST and same-day duration, price boundaries/exact total, pagination bounds, no arbitrary SQL sort, profile/college normalization, non-onboarded/guest guards, file limits/spoofed MIME/multipart order, image cleanup on failure.
- Access: own-only listing writes; hidden guest detail 404; unrelated booking 404; wrong participant operation 403; PENDING/EXPIRED/terminal contacts never exposed, only consented snapshot live, change profile before approval -> CONTACT_CHANGED; API never exposes HMACs or Google sub.
- Booking: same-borrower live overlap reject; different borrowers pending overlap allowed; locked approval A/B yields one CONFIRMED; nonoverlap approvals succeed; approve vs block and pause/cancel/expiry races; check stale no-show releases, compare deadline after lock wait, price/max edit honors quote, archive commitments blocked; all claims/outbox rollback on failure. Assert actual DB rows and no partial claims, not only response status. Force separate concurrent Prisma transactions on real PG with deterministic barrier.
- Code lifecycle: role, operation, leading zeros, expiry, attempts persistent on 4xx, cooldown, 15 across regenerations, 24h reset, replay/state atomic, 2 active attempts cannot both succeed; actual return day guard, overdue next booking stays intact, early return releases tomorrow onward. No cancellation ACTIVE. Review eligibility + exact one, private/guest views.
- Worker: duplicate intent prevented, delayed job action checks, due/overdue reminders skipped after completion, failure/retry/uncertain and dashboard not corrupted. Health/readiness and migration from clean DB; verify schema constraints directly via intentionally invalid inserts under integration tests. Keep test additions incremental, not after all development.

### Interview explanation

| Question | RentLoop answer |
|---|---|
| Why `/approve` rather than generic booking PATCH? | State transition is a domain operation: approval has checks, calendar claims, rejection of conflicting pending requests and outbox effects. Explicit command prevents clients choosing arbitrary status. |
| Why 409 vs 400 vs 403? | Bad input (e.g. invalid date) is 400, valid request conflicting with current booking state is 409, authenticated wrong role is 403; use 404 to hide unrelated private resources. Frontend can act on stable error codes. |
| How prevent double booking? | PostgreSQL per-listing row lock serializes read-check-write; PK on listing/day is final backstop; pending doesn't claim. READ COMMITTED re-read after lock plus transaction; unrelated listings independent. |
| Why separate schedule and physical possession? | A physically overdue item may still have a later confirmed calendar reservation. Partial unique ACTIVE and actual-return-day guard prohibit impossible handovers without cancelling future bookings. |
| Why JWT plus DB session? | Short JWT lifetime, convenience of opaque rotating app refresh, immediate family revocation next auth check; DB session lookup trades pure statelessness for replay detection and logout. Google only proves identity. |
| Why HMAC for six digits, SHA-256 for refresh? | Six-digit code low entropy brute-forceable if only hashed after DB leak; keyed HMAC needs server secret. Refresh is high-entropy random, hash feasible safely. Persistent budgets plus role/time checks limit online guessing. |
| Why outbox vs email inside approval? | Atomic booking + event intent, email cannot join PG transaction; send outside locks with dedup and bounded retries. Exactly-once provider delivery not guaranteed. |
| Why Prisma and raw SQL? | Typed ordinary CRUD + migration productivity, parameterized native operations still needed for explicit row lock, DB clock, calendar bulk insert and SKIP LOCKED. Same tx client maintains atomicity. |
| Why no Redis/idempotency table? | Modest bounded scope; PG correctness, unique claims/outbox/review, contextual retry semantics; avoid extra infrastructure. General create requests still not globally exactly-once. |
| Why CSRF if HttpOnly? | HttpOnly limits JS reading credentials but browser still attaches cookies to requests. Origin + signed session-bound CSRF header guard unsafe actions; OAuth state separately binds redirect. |

## 15. Decisions made within Phase 4 and next steps

Minor implementation choices, not new MVP features:
- `/api/v1` + JSON envelopes, domain commands, 400 validation, 409 state conflicts, private 404; stable offset paging; decimal/date wire formats. One session probe for bootstrap when expired cookie absent; narrow refresh path, stable signed CSRF cookie, exact-origin checks, 10-minute browser flow TTL. No persistent store for generic idempotency keys; no extra session/device endpoints. One browser login creates session, no arbitrary redirect.
- Unified profile PATCH for onboarding, collegeName normalized fallback, contextual explicit consent in request/approval; withdrawal before commitment by cancellation, snapshots until terminal. No global preference toggle or separate consent table. A public user's college-first default newest sort can be overridden by explicit price sort or filter. Public contact is always hidden.
- Bounded multipart create and full gallery order replacement, 5 MiB per image / max five, metadata field; no unattached uploads. Listing status PATCH, bounded block PUT/DELETE, calendar range up to 90 days. Effective-state reads, no mutations on GET. DTOs select privacy-safe fields; no change to 12-table schema.
- Initial route rate limits and operational health routes; single dashboard summary plus reusable paged own resources; no notification endpoints. Internal email no-show notifies both parties, due/overdue borrower only. Swagger/OpenAPI 3.1 maintained during implementation, not generated yet.
- Minor defaults need validation by working integration tests, not claimed production-ready. Actual stable Node/Prisma/Express/Zod/OIDC versions, Prisma generated-column/partial-index mapping, specific provider and deployment choices deferred to initialization (official docs at that time). No source baseline files changed in this phase.

### Phase 5 — Project Initialization & Development Environment Setup

This is the final dedicated planning document. Next, do implementation incrementally (backend written by developer, mentor guides/reviews; frontend assistance as needed). Start directly with this setup checklist; don't spend another full phase on design.

1. Create Git repository `rentloop/` with `frontend/`, `backend/`, `docs/`, root README, `.gitignore` (`node_modules`, build, real `.env`, logs), root Docker Compose for local PostgreSQL first. Keep independent package.json and lockfiles for two apps (no monorepo framework required). Pick/pin supported Node LTS, npm, stable Prisma/PostgreSQL versions; verify local Windows tooling and official docs. Use matching PostgreSQL major in local/CI/deployment.
2. Set up Vite React TypeScript frontend, Tailwind/shadcn, React Router, Lucide; configure Vite `/api` proxy to backend for same-origin local cookies. Set up Express TypeScript backend, strict tsconfig, scripts dev/build/start/lint/typecheck/test, Zod config validation, Vitest/Supertest. Establish env example (no real secrets): DATABASE_URL, APP_ORIGIN, PORT, GOOGLE_CLIENT_ID/SECRET, GOOGLE_REDIRECT_URI, separate access JWT/CSRF/verification/flow secrets, Cloudinary credentials, mail provider settings; pin dependencies/commit locks. Optional provider variables validated when feature enabled, production requires necessary config.
3. Start local PG via Compose, initialize Prisma with official version-specific adapter setup and single shared Client/pool; author schema and reviewed initial migration faithfully from DATABASE_DESIGN.md; customize SQL for CHECK, partial indexes, generated total, deferrable/compound uniqueness/FKs as required. Verify on fresh real DB and commit migrations; no `db push` production. Seed categories and curated colleges idempotently; separate demo data. Resolve unsupported Prisma mapping behavior before writing core services.
4. Add `src/app.ts` (testable Express app), `server.ts`, `worker.ts` (later), `config/`, `db/`, `middleware/`, `utils/`, `modules/` with feature-local routes/controllers/services/repositories/validators as actually required; no empty abstraction framework. Implement basic request IDs/error handler/health routes and one Supertest/readiness test as first vertical slice. Only after running setup succeeds, implement auth module with OAuth and session tests, then catalog and booking core.
5. Day 1 finish skeleton/migrations; day 2 auth/onboarding; day 3 listings/availability + frontend start; day 4 booking commands/locks/race tests; day 5 verification/physical lifecycle/dashboard; day 6 reviews/worker/email/UI integration; day 7 regression, CI, deployment & smoke test; day 8 buffer/readme/demo/interview. Cut optional polish, not transaction/security tests. This is a target not guaranteed timeline.

**Developer action:** Add this file to ChatGPT project sources and local `docs/API_CONTRACTS.md`, commit it with REQUIREMENTS.md, ARCHITECTURE.md and DATABASE_DESIGN.md. Start Phase 5 (Project Initialization & Development Environment Setup) with actual environment/bootstrap steps; no further dedicated planning chat needed. Keep `DEVELOPMENT_PROGRESS.md` updated during implementation.

### Technical references (official guidance)

- Google OpenID Connect: https://developers.google.com/identity/openid-connect/openid-connect
- RFC 9700 §4.14 refresh token protection: https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14
- OWASP CSRF prevention (signed double-submit): https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
- OpenAPI 3.1 specification: https://spec.openapis.org/oas/v3.1.0
- PostgreSQL explicit locking and constraints: https://www.postgresql.org/docs/current/explicit-locking.html and https://www.postgresql.org/docs/current/ddl-constraints.html
- Prisma interactive transactions/customized migrations: https://www.prisma.io/docs/orm/prisma-client/queries/transactions and https://www.prisma.io/docs/orm/prisma-migrate/workflows/unsupported-database-features
