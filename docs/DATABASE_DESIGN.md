# RentLoop — Database Design & ER Diagram

**Version:** 1.1 | **Status:** Phase 3 design baseline (ready for Phase 4; not yet implemented) | **Date:** 2026-12-24  
**Sources of truth:** REQUIREMENTS.md v1.1, ARCHITECTURE.md v1.2, project instructions. **Delivery target:** 7–8 development days.

## 1. Scope and conventions

PostgreSQL is the single authoritative database. Target PostgreSQL 16+ (use the same major version in local, CI and deployed environments). Use Prisma ORM for routine access, Prisma Migrate for migrations, and parameterized raw SQL through the same Prisma interactive transaction client for specialized PostgreSQL operations. No Redis, BullMQ, separate rental table, payment table, notification center, audit-event framework or job queue service. A listing is exactly one physical item. One user can be lender and borrower.

- Snake_case table/column names. UUID primary keys for core entities (native gen_random_uuid()); small integer identity for static categories, UUID for colleges. No need for unpredictable IDs as an authorization mechanism.
- DATE represents whole inclusive IST calendar days. TIMESTAMPTZ represents an instant; configure DB/app handling in UTC, derive calendar dates explicitly in Asia/Kolkata. Do not parse DATE as a JavaScript local-midnight timestamp; transfer YYYY-MM-DD strings and use SQL date arithmetic.
- NUMERIC(10,2) for INR daily prices; NUMERIC(12,2) generated total. No JS float arithmetic for money; Prisma Decimal values should be serialized as exact decimal strings at the API boundary; use SQL or exact decimal/minor-unit conversion. Free is zero.
- Explicit CHECK constraints with text statuses (easier MVP migrations than PostgreSQL enum types), NOT NULL for required columns, foreign keys, unique constraints and targeted indexes. Use named constraints for predictable error mapping. Defaults apply only on insert: explicitly update updated_at in writes. Use DB clock for action-time decisions.
- Deletion: no account hard-delete workflow in MVP; no listing hard-delete operation. Archive and keep history. RESTRICT references unless an owned child can be safely removed with its parent. Never cascade from a user/listing into bookings or reviews.
- SQL below is the canonical proposed DDL, organized in migration order; it is design, not an applied migration. Unspecified defaults mean no default; nullable columns default to NULL.

## 2. Entities and ERD

| Table | Responsibility | Primary key |
|---|---|---|
| colleges | Self-reported college directory | id |
| users | Google identity and profile | id |
| auth_sessions | Revocable login/session family | id |
| refresh_tokens | Rotation generations and consumed hash history | id |
| categories | Fixed marketplace taxonomy | id |
| listings | One physical item, listing state and pricing | id |
| listing_images | Cloudinary references, ordered cover/gallery | id |
| bookings | Request, frozen price, lifecycle and physical handover | id |
| calendar_claims | Exclusive booking or personal-block days | listing_id, claim_date |
| verification_codes | Current challenge and cross-generation attempt budget per operation | booking_id, operation |
| reviews | One borrower review per completed booking | booking_id |
| notification_outbox | Durable email intents and worker delivery state | id |

```mermaid
erDiagram
    COLLEGES o|--o{ USERS : selected_by
    COLLEGES ||--o{ LISTINGS : marketplace_location
    USERS ||--o{ AUTH_SESSIONS : signs_in
    AUTH_SESSIONS ||--|{ REFRESH_TOKENS : rotates
    USERS ||--o{ LISTINGS : owns
    CATEGORIES ||--o{ LISTINGS : classifies
    LISTINGS ||--|{ LISTING_IMAGES : contains
    USERS ||--o{ BOOKINGS : borrows
    USERS o|--o{ BOOKINGS : cancellation_actor
    LISTINGS ||--o{ BOOKINGS : requested_for
    LISTINGS ||--o{ CALENDAR_CLAIMS : reserves
    BOOKINGS o|--o{ CALENDAR_CLAIMS : optionally_claims
    BOOKINGS ||--o{ VERIFICATION_CODES : verifies
    BOOKINGS ||--o| REVIEWS : receives
    BOOKINGS ||--o{ NOTIFICATION_OUTBOX : produces
    USERS ||--o{ NOTIFICATION_OUTBOX : receives
```

Each booking has exactly one borrower and one listing; lender is listings.owner_id, immutable. A user before onboarding has no college, afterward exactly one. A listing has one category and college. Images 1–5 on any committed listing (DB enforces at most five; service enforces minimum/contiguous positions). A session has at least one refresh token after successful login; token history is many per session. One calendar claim may have no booking (manual block), or exactly one booking belonging to the same listing. Bookings have zero to 30 scheduled reservation claims; two possible code operations maximum. Notification intents are per booking, event type and recipient; a booking may have many. Review author and listing are derived via booking; no redundant review author or listing columns.

## 3. Identity and college — 001_identity.sql

```sql
CREATE TABLE colleges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(160) NOT NULL CHECK (length(btrim(name)) > 0),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX colleges_name_ci_uq
    ON colleges (lower(btrim(name)));

CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    google_sub varchar(255) NOT NULL UNIQUE,
    email varchar(320) NOT NULL CHECK (length(btrim(email)) > 0),
    name varchar(120) NOT NULL CHECK (length(btrim(name)) > 0),
    avatar_url text,
    college_id uuid REFERENCES colleges(id) ON DELETE RESTRICT,
    phone varchar(20) CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
    bio varchar(500),
    department varchar(100),
    graduation_year smallint CHECK (graduation_year BETWEEN 1900 AND 2200),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_college_idx ON users(college_id);
```

**Why:** google_sub identifies a returning user even if email changes. The Google OIDC issuer is validated, so no provider table/issuer column is necessary for Google-only login. Email is not a login key, not necessarily immutable, not unique; validate verified email/claims on callback. Use atomic upsert on google_sub, update Google identity attributes while preserving onboarding fields; do not link different subjects by email. Never store Google tokens or passwords. Nullable college_id represents onboarding incomplete; protected business actions require non-null. Optional phone is normalized E.164-like format by service, not verified. DB checks basic shape, application validates meaningful year, field lengths and URLs. Store only safe public fields in public projections; never SELECT * into public JSON.

College records normalize the repeated college name, support matching and filtering. Seed a small curated directory of colleges used in the demo; onboarding selects one, or backend can add a normalized name when needed (trim/case-insensitive unique key, safe upsert). No institution verification. Listing college is captured from current owner profile at listing creation; a later profile change must not silently relocate listed items. Explicit owner edit may update listing college to current profile when appropriate; pickup commitments cannot be invalidated. This is a marketplace-location fact, not a duplicate canonical user attribute.

## 4. Application sessions and refresh-token rotation — 002_auth.sql

```sql
CREATE TABLE auth_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    revoke_reason text CHECK (revoke_reason IN ('LOGOUT','TOKEN_REUSE')),
    CONSTRAINT session_lifetime_ck CHECK (
        expires_at > created_at
        AND expires_at <= created_at + interval '168 hours'
    ),
    CONSTRAINT session_revocation_ck CHECK (
        (revoked_at IS NULL AND revoke_reason IS NULL)
        OR (revoked_at IS NOT NULL AND revoke_reason IS NOT NULL
            AND revoked_at >= created_at)
    )
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);
CREATE INDEX auth_sessions_expiry_idx ON auth_sessions(expires_at);

CREATE TABLE refresh_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES auth_sessions(id) ON DELETE CASCADE,
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    generation integer NOT NULL CHECK (generation >= 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz CHECK (consumed_at >= created_at),
    CONSTRAINT refresh_generation_uq UNIQUE (session_id, generation),
    CONSTRAINT refresh_lifetime_ck CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX refresh_one_unconsumed_uq
    ON refresh_tokens(session_id) WHERE consumed_at IS NULL;
```

**Why two tables?** Each login creates a single session (family), but each rotation creates a new token. Session row revocation invalidates the whole family without updating every token or deleting replay evidence. Separate login on another device has a different session ID. Generation makes history unambiguous; one unconsumed token per family is a partial unique index, not a claim that an unconsumed token remains usable after session expiry/revocation. token_hash is SHA-256 of a CSPRNG opaque credential with at least 256 bits of entropy, not a raw token. Unlike six-digit codes, high entropy resists offline enumeration. Retain consumed hashes through absolute session expiry; cleanup expired families in bounded batches, cascade their tokens. Never log secrets or put them in URLs/localStorage.

**Login:** validate Google OIDC Authorization Code + PKCE, state, nonce, issuer/audience/signature/expiry and appropriate verified-email claims; short-lived browser-bound flow handled by maintained OIDC library, not a long-lived database session table. Upsert user, then create session and generation 1 in one transaction. Set expires_at = creation instant + 168 hours; every token expires at that same session expiry (cross-table invariant enforced by service). Use 15-minute signed access JWT capped by absolute expiry, containing minimal sub/sid/issuer/audience/expiry. Cookies host-only, HttpOnly, Secure in production, SameSite=Lax, refresh scope narrow. Signed session-bound double-submit CSRF and strict Origin checks for unsafe requests including refresh/logout; use refresh session even when access JWT expired. Exact HTTP shape deferred to Phase 4. No JWT storage; validate signature/claims and check session + user on every protected request. Revocation takes effect on the next authorization check, not retroactively for an already authorized in-flight action.

**Rotation transaction:**
1. Hash presented token; find token/session ID without locking token; unknown => fail without revoking any session.
2. Validate session-bound CSRF/Origin; lock the session row FOR UPDATE. Re-read token and session fresh. Use clock_timestamp() after waiting. Cleanup and logout follow the same session lock protocol.
3. Expired or revoked session => reject. For a known consumed token in an active session: set revoked_at/reason TOKEN_REUSE; commit revocation, clear cookies, require login. Do not throw before commit.
4. Otherwise require unconsumed valid generation and expiry; consume old row, insert next generation with new random token/hash, same absolute expiry; commit. Set new access and refresh cookies only after commit.
5. Logout: authorize active session from access JWT or valid refresh cookie, lock session, revoke and commit, clear cookies/CSRF. No session extension; no Google refresh credentials.

Example: session S issues R1 generation 1. Legitimate refresh consumes R1 and inserts R2. A stolen R1 presented again is recognized by its retained hash and revokes S (R2 and access JWTs carrying S become unusable at authorization check). A second device's session is unchanged. Two concurrent R1 refreshes: one succeeds; the other sees consumed R1 and revokes S. Browser single-flight/cross-tab coordination and retry-at-most-once minimize legitimate replay; a lost response can force re-login. No grace window. Rotation does not preclude all credential theft or XSS. Never hold a session lock while acquiring listing locks; auth transaction finishes before business transaction.

## 5. Catalog and listing images — 003_catalog.sql

```sql
CREATE TABLE categories (
    id smallint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    slug varchar(60) NOT NULL UNIQUE,
    name varchar(100) NOT NULL UNIQUE
);

CREATE TABLE listings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    college_id uuid NOT NULL REFERENCES colleges(id) ON DELETE RESTRICT,
    category_id smallint NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    title varchar(120) NOT NULL CHECK (length(btrim(title)) > 0),
    description varchar(2000) NOT NULL CHECK (length(btrim(description)) > 0),
    condition text NOT NULL CHECK (condition IN ('LIKE_NEW','GOOD','FAIR','POOR')),
    daily_price numeric(10,2) NOT NULL CHECK (daily_price >= 0),
    preferred_pickup_location varchar(250) NOT NULL
        CHECK (length(btrim(preferred_pickup_location)) > 0),
    usage_instructions varchar(1000),
    max_rental_days smallint NOT NULL DEFAULT 30
        CHECK (max_rental_days BETWEEN 1 AND 30),
    status text NOT NULL DEFAULT 'PUBLISHED'
        CHECK (status IN ('PUBLISHED','PAUSED','ARCHIVED')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE listing_images (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id uuid NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    cloudinary_public_id text NOT NULL UNIQUE,
    image_url text NOT NULL,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 5),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT listing_image_position_uq UNIQUE (listing_id, position)
        DEFERRABLE INITIALLY IMMEDIATE
);

CREATE INDEX listings_owner_idx ON listings(owner_id, created_at DESC, id);
CREATE INDEX listings_market_new_idx ON listings(created_at DESC, id DESC)
    WHERE status = 'PUBLISHED';
CREATE INDEX listings_market_price_idx ON listings(daily_price, id)
    WHERE status = 'PUBLISHED';
CREATE INDEX listings_market_college_idx ON listings(college_id, created_at DESC, id DESC)
    WHERE status = 'PUBLISHED';
CREATE INDEX listings_market_category_idx ON listings(category_id, created_at DESC, id DESC)
    WHERE status = 'PUBLISHED';

INSERT INTO categories(slug,name) VALUES
 ('books-study','Books & Study Materials'),
 ('calculators-instruments','Calculators & Academic Instruments'),
 ('electronics-accessories','Electronics & Accessories'),
 ('project-lab','Project & Lab Equipment'),
 ('cameras-photography','Cameras & Photography'),
 ('sports','Sports Equipment'),
 ('others','Others');
```

Categories use stable slugs and seeded rows rather than repeated strings. Owner immutable, no transfer feature. Condition POOR still means functional. Images are separate 1:N records rather than image1...image5 columns; position 1 is cover, no duplicate is_cover. Unique slots 1–5 enforce max count; service enforces at least one and contiguous positions in the same listing transaction. For reorder use SET CONSTRAINTS listing_image_position_uq DEFERRED within transaction or replace ordered records atomically. No binary image data in DB. Validate file type, count and size; persist vetted Cloudinary URLs and public IDs only. Upload outside locks; on DB failure clean new uploads best-effort, after committed deletion clean obsolete images best-effort. There is no distributed atomic transaction with Cloudinary.

Listing create + images is atomic. Only owner may edit; status changes take listing lock. Pause and archive reject pending requests atomically with outbox intents; preserve existing approved/active bookings on pause. Archive only if no effective confirmed/active booking remains after deadline reconciliation. Terminal archive is retained; no republish archived (paused may republish). Avoid material changes that invalidate commitments; booking quote and dates never edited when listing price/max changes. For MVP reject material changes to condition, pickup, identity/description or college during confirmed/active commitments; price changes allowed for new requests only, image edits allowed if not misrepresenting item. Preferred pickup is public campus location; actual arrangements remain external. No quantity, availability Boolean or stored rating.

## 6. Bookings and calendar claims — 004_booking.sql

```sql
CREATE TABLE bookings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id uuid NOT NULL REFERENCES listings(id) ON DELETE RESTRICT,
    borrower_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    start_date date NOT NULL,
    end_date date NOT NULL,
    daily_price_snapshot numeric(10,2) NOT NULL CHECK (daily_price_snapshot >= 0),
    total_price numeric(12,2) GENERATED ALWAYS AS
        (daily_price_snapshot * (end_date - start_date + 1)) STORED,
    status text NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','CONFIRMED','ACTIVE','COMPLETED',
                          'REJECTED','CANCELLED','EXPIRED')),
    created_at timestamptz NOT NULL DEFAULT now(),
    pending_expires_at timestamptz NOT NULL,
    approved_at timestamptz,
    actual_handover_at timestamptz,
    actual_return_at timestamptz,
    closed_at timestamptz,
    closed_reason text CHECK (closed_reason IN (
        'MANUAL_REJECTION','BOOKING_CONFLICT','LENDER_BLOCKED',
        'LISTING_PAUSED','LISTING_ARCHIVED','PENDING_EXPIRED','NO_SHOW','CANCELLED'
    )),
    reason_detail varchar(500),
    cancelled_by uuid REFERENCES users(id) ON DELETE RESTRICT,
    borrower_contact_email varchar(320),
    borrower_contact_phone varchar(20),
    lender_contact_email varchar(320),
    lender_contact_phone varchar(20),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT booking_listing_pair_uq UNIQUE (listing_id, id),
    CONSTRAINT booking_duration_ck CHECK (end_date - start_date BETWEEN 0 AND 29),
    CONSTRAINT booking_pending_deadline_ck CHECK (pending_expires_at > created_at),
    CONSTRAINT booking_timestamp_order_ck CHECK (
        (approved_at IS NULL OR approved_at >= created_at)
        AND (actual_handover_at IS NULL OR
            (approved_at IS NOT NULL AND actual_handover_at >= approved_at))
        AND (actual_return_at IS NULL OR
            (actual_handover_at IS NOT NULL AND actual_return_at >= actual_handover_at))
        AND (closed_at IS NULL OR closed_at >= created_at)
        AND (closed_at IS NULL OR approved_at IS NULL OR closed_at >= approved_at)
        AND (actual_return_at IS NULL OR closed_at = actual_return_at)
    ),
    CONSTRAINT booking_state_shape_ck CHECK (
        (status = 'PENDING' AND approved_at IS NULL AND actual_handover_at IS NULL
            AND actual_return_at IS NULL AND closed_at IS NULL AND closed_reason IS NULL)
        OR (status = 'CONFIRMED' AND approved_at IS NOT NULL AND actual_handover_at IS NULL
            AND actual_return_at IS NULL AND closed_at IS NULL AND closed_reason IS NULL)
        OR (status = 'ACTIVE' AND approved_at IS NOT NULL AND actual_handover_at IS NOT NULL
            AND actual_return_at IS NULL AND closed_at IS NULL AND closed_reason IS NULL)
        OR (status = 'COMPLETED' AND approved_at IS NOT NULL AND actual_handover_at IS NOT NULL
            AND actual_return_at IS NOT NULL AND closed_at IS NOT NULL AND closed_reason IS NULL)
        OR (status = 'REJECTED' AND approved_at IS NULL AND actual_handover_at IS NULL
            AND actual_return_at IS NULL AND closed_at IS NOT NULL AND closed_reason IS NOT NULL
            AND closed_reason IN ('MANUAL_REJECTION','BOOKING_CONFLICT','LENDER_BLOCKED',
                                  'LISTING_PAUSED','LISTING_ARCHIVED'))
        OR (status = 'CANCELLED' AND actual_handover_at IS NULL AND actual_return_at IS NULL
            AND closed_at IS NOT NULL AND closed_reason IS NOT NULL AND closed_reason = 'CANCELLED')
        OR (status = 'EXPIRED' AND actual_handover_at IS NULL AND actual_return_at IS NULL
            AND closed_at IS NOT NULL AND closed_reason IS NOT NULL
            AND ((approved_at IS NULL AND closed_reason = 'PENDING_EXPIRED')
                OR (approved_at IS NOT NULL AND closed_reason = 'NO_SHOW')))
    ),
    CONSTRAINT booking_cancel_actor_ck CHECK (
        (status = 'CANCELLED' AND cancelled_by IS NOT NULL)
        OR (status <> 'CANCELLED' AND cancelled_by IS NULL)
    ),
    CONSTRAINT booking_confirmed_cancel_reason_ck CHECK (
        status <> 'CANCELLED' OR approved_at IS NULL
        OR (reason_detail IS NOT NULL AND length(btrim(reason_detail)) > 0)
    ),
    CONSTRAINT booking_contact_shape_ck CHECK (
        (status = 'PENDING'
            AND (borrower_contact_email IS NOT NULL OR borrower_contact_phone IS NOT NULL)
            AND lender_contact_email IS NULL AND lender_contact_phone IS NULL)
        OR (status IN ('CONFIRMED','ACTIVE')
            AND (borrower_contact_email IS NOT NULL OR borrower_contact_phone IS NOT NULL)
            AND (lender_contact_email IS NOT NULL OR lender_contact_phone IS NOT NULL))
        OR (status IN ('COMPLETED','REJECTED','CANCELLED','EXPIRED')
            AND borrower_contact_email IS NULL AND borrower_contact_phone IS NULL
            AND lender_contact_email IS NULL AND lender_contact_phone IS NULL)
    )
);

CREATE UNIQUE INDEX bookings_one_active_per_listing_uq
    ON bookings(listing_id) WHERE status = 'ACTIVE';
CREATE INDEX bookings_listing_status_dates_idx
    ON bookings(listing_id, status, start_date, end_date);
CREATE INDEX bookings_borrower_history_idx ON bookings(borrower_id, created_at DESC, id DESC);
CREATE INDEX bookings_listing_history_idx ON bookings(listing_id, created_at DESC, id DESC);
CREATE INDEX bookings_pending_same_borrower_idx
    ON bookings(listing_id, borrower_id, start_date, end_date) WHERE status = 'PENDING';
CREATE INDEX bookings_pending_expiry_idx
    ON bookings(pending_expires_at, id) WHERE status = 'PENDING';
CREATE INDEX bookings_no_show_idx ON bookings(end_date, id) WHERE status = 'CONFIRMED';
CREATE INDEX bookings_active_due_idx ON bookings(end_date, id) WHERE status = 'ACTIVE';
CREATE INDEX bookings_actual_return_idx ON bookings(listing_id, actual_return_at DESC)
    WHERE status = 'COMPLETED';

CREATE TABLE calendar_claims (
    listing_id uuid NOT NULL REFERENCES listings(id) ON DELETE RESTRICT,
    claim_date date NOT NULL,
    claim_type text NOT NULL CHECK (claim_type IN ('RESERVATION','BLOCK')),
    booking_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT calendar_claims_pk PRIMARY KEY (listing_id, claim_date),
    CONSTRAINT calendar_claim_type_ck CHECK (
        (claim_type = 'RESERVATION' AND booking_id IS NOT NULL)
        OR (claim_type = 'BLOCK' AND booking_id IS NULL)
    ),
    CONSTRAINT calendar_booking_listing_fk FOREIGN KEY (listing_id, booking_id)
        REFERENCES bookings(listing_id, id) ON DELETE RESTRICT
);
CREATE INDEX claims_booking_idx ON calendar_claims(booking_id, claim_date)
    WHERE booking_id IS NOT NULL;
```

### 6.1 Booking columns and business meaning

- listing_id + borrower_id identify participation; landlord/lender is immutable listing owner. Service prevents self-rental by comparing borrower and owner; FK cannot perform that comparison.
- start_date/end_date: scheduled interval immutable; duration = end - start + 1, between 1 and 30, lender maximum checked at submission. Reject non-finite/out-of-range dates and past dates in service; dates limited to ordinary valid calendar dates. No time-dependent CHECK using CURRENT_DATE: a previously valid record naturally becomes past.
- daily_price_snapshot and generated total_price preserve requests even if current listing price changes. Example ₹35.50 × 3 = ₹106.50. Stored generated total guarantees consistency; duration is not stored.
- pending_expires_at = LEAST(created_at + interval '48 hours', ((start_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')). Expiry exclusive at deadline, not the last representable microsecond. Calculate from the same fresh instant as created_at under lock. No-show deadline = ((end_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'), derived, indexed via end_date. Do not store overdue flag; status ACTIVE and end_date < IST today is overdue.
- approved_at, actual_handover_at, actual_return_at record distinct events. closed_at for terminal state. closed_reason distinguishes automated/manual rejections, pending expiry, no-show and cancellations. reason_detail optional for manual rejection, required for confirmed cancellation (short reason or other explanation). cancelled_by identifies actor; service verifies participant, pending cancellation borrower only. Terminal closure retains history. No separate rentals table.
- Contact consent: each party explicitly selects email and/or phone from their current verified Google email / optional profile phone. At request, persist only selected borrower contact values; at approval validate borrower-selected methods still available/match current profile (if withdrawn or changed, reject approval and have borrower cancel/rebook), obtain lender consent and persist chosen lender values. Email fallback if phone absent, explicitly consented; both parties must have at least one method. These intentional, short-lived snapshots prevent later profile edits from exposing newly entered unconsented data or silently changing agreed contacts; only booking participants may see the other party's selected contacts when effectively CONFIRMED/ACTIVE. Pending snapshots are not visible to lender. Clear all four snapshot columns on terminal state in same transaction. Profile email/phone remain private; no contact history or separate consent table. For MVP explain on consent screen that agreed values remain available until closure, and that already shared contacts cannot be recalled. Users can cancel before handover; active rentals cannot be cancelled. Phone can support phone/WhatsApp links, no SMS verification.
- Timestamp/state checks enforce row consistency. They do not enforce old-state-to-new-state transitions or cross-table ownership, dates, status/claim cardinality, privacy or immutable quote. Service uses locked read, conditional state updates and tests. Avoid triggers and elaborate state-event logging in MVP.

### 6.2 State machine

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> CONFIRMED: approve
    PENDING --> REJECTED: reject / conflict / pause / archive
    PENDING --> CANCELLED: borrower cancels
    PENDING --> EXPIRED: deadline
    CONFIRMED --> ACTIVE: handover verified
    CONFIRMED --> CANCELLED: participant cancels
    CONFIRMED --> EXPIRED: no-show
    ACTIVE --> COMPLETED: return verified
    COMPLETED --> [*]
    REJECTED --> [*]
    CANCELLED --> [*]
    EXPIRED --> [*]
```

No other transitions. Overdue is derived and stays ACTIVE. Confirmed handover is permitted only during inclusive scheduled dates, regardless of listing pause. Confirmed cancellation after no-show deadline is invalid even if worker delayed; reconcile expiry first. No active cancellation or extensions.

### 6.3 Calendar claims: why daily rows?

Pending bookings have no claims. Confirmed/active hold all scheduled days (including already elapsed scheduled days); completed retains historical scheduled days through actual return day, releasing unused later scheduled days. Blocks use same table, no booking_id. One primary key on (listing_id, claim_date) prevents any duplicate day for an item, whether two reservations, block/reservation or two blocks. The composite FK makes it impossible to attach a reservation to the wrong listing. Matching booking date range, exact claim count and status require transactional service; uniqueness cannot guarantee that a missing claim was created. Do not insert claims with ON CONFLICT DO NOTHING for approval: partial success is invalid.

Example: A requests Dec 25–27; B requests Dec 27–29. Both pending allowed; if A approved, claims:

| listing | claim_date | type | booking |
|---|---|---|---|
| calculator L | 2026-12-25 | RESERVATION | A |
| calculator L | 2026-12-26 | RESERVATION | A |
| calculator L | 2026-12-27 | RESERVATION | A |
| calculator L | 2026-12-29 | BLOCK (if later added) | NULL |

B is automatically rejected due to shared Dec 27. Dec 28 remains free. If lender blocked Dec 27 first, A cannot be confirmed. Conflicting block request fails as a whole; duplicate existing manual blocks can be treated as idempotent no-op, but never skip reservation conflicts. Unblock deletes BLOCK claims only, never reservations. Manual blocks: max 90 inclusive days per operation, within tomorrow through today + 365 days IST (future-only); unblocking same bounded range is idempotent. Existing elapsed blocks may be retained for MVP, or pruned by later maintenance; no separate block group table or block reason. New booking/block affecting a physically unavailable current day rejected where applicable. Block operation rejects overlapping PENDING, not CONFIRMED/ACTIVE.

Scheduled availability and physical possession are different. If A scheduled Dec 25–27 actually returns Dec 29, a future reservation B Dec 28–30 remains valid but cannot hand over while A ACTIVE or on Dec 29. Do not extend A's claims into B's scheduled dates or automatically cancel B. B may collect Dec 30 or cancel while still confirmed. Last actual return date guard handles same-day late return even if A had no claim for Dec 29. If A returns Dec 26, release A's Dec 27 claim and keep Dec 25–26. No same-day turnover, price changes or automatic compensation. Completed historical claims occupy past days and sometimes today; no need to recreate late-day claims on return. Future calendar not indefinitely marked unavailable for overdue item; show known current restrictions and make future uncertainty clear.

## 7. Transactions and concurrency

### 7.1 Common protocol

Use READ COMMITTED (default) and SELECT ... FOR UPDATE on listing row for every booking/availability-sensitive write. Start a Prisma interactive transaction at READ COMMITTED; get listing ID via immutable lookup if action starts from booking ID; acquire listing lock before booking or code locks. Re-read booking, listing, claims and physical state in subsequent statements after acquiring lock (not a pre-lock snapshot or a join evaluated before waiting). Lock the relevant booking(s) in ascending id order if needed; multiple listings, if ever used, ordered by id. All repositories use the same transaction client (tx); ORM and tagged-template raw queries share that client. Never use the global Prisma client for a query inside the transaction: a separate connection breaks atomicity.

```sql
BEGIN;
SELECT id FROM listings WHERE id = $1 FOR UPDATE;
-- After lock and fresh reads:
SELECT clock_timestamp() AS action_time;
-- Derive IST today from action_time. Validate/reconcile and mutate.
COMMIT;
```

Within Prisma use parameterized tx.$queryRaw for SELECT ... FOR UPDATE and SELECT clock_timestamp(); use the latter once after locks for the logical action, and recheck time if substantial delay before transition. now() is transaction-start timestamp; waiting on a lock could cross a deadline. Reconcile stale pending and no-show confirmed state for this listing before availability-sensitive mutations; expiry releases confirmed claims, clears contacts, enqueues event. On a normal business rejection after reconciliation, commit the reconciliation and return rejection without performing invalid mutation. On SQL error roll back whole transaction; if expected constraint failure needs earlier expiry effects persisted, handle via savepoint or separate subsequent reconciliation, not commit an aborted transaction. Do not rollback failed verification counters just to return an error. Keep transaction short; no external network calls, image upload or email while holding locks. Set bounded interactive transaction wait/timeout and PostgreSQL lock/statement timeouts; Prisma commits on normal return and rolls back on throw, releases the pooled connection automatically. Retry bounded transient transaction conflicts/deadlocks (Prisma error P2034 or underlying PostgreSQL 40P01/40001 as applicable); map P2002 or underlying 23505 by named constraint/index to conflict. Do not retry invalid/expired business actions.

```mermaid
sequenceDiagram
    participant A as Request A
    participant DB as PostgreSQL
    participant B as Request B
    A->>DB: BEGIN; lock listing L
    B->>DB: BEGIN; lock L (wait)
    A->>DB: Re-read and validate A
    A->>DB: Insert dates; confirm A; reject overlaps; enqueue
    A->>DB: COMMIT
    DB-->>B: Lock granted
    B->>DB: Read fresh status and calendar
    B->>DB: Conflict / already rejected; no claim
    B->>DB: End transaction
```

Why lock listing instead of bookings/claims? When no reservation exists, querying matching rows FOR UPDATE locks nothing, allowing both transactions to observe availability. The stable listing row always exists. Locks serialize writers only for the same item; other listings proceed concurrently. Ordinary reads use MVCC and can read last committed state. Uniqueness remains final backstop even if a writer bypasses lock protocol; it cannot guarantee complete claims, proper status/authorization or notification intents. A late worker cannot be trusted for correctness.

### 7.2 Transaction boundaries and invariants

| Action | Atomic DB changes under listing lock |
|---|---|
| Create request | Reconcile deadlines; check onboarded borrower, published, not own listing, start/end/max duration, current-day physical restrictions and claims; reject overlapping live pending for same borrower; capture price/contact/deadline; insert PENDING and lender email intent. |
| Approve | Verify owner, effective PENDING and nonexpired, published, contact consent and current availability again; claim every day; set CONFIRMED/approved_at/lender consent; reject overlapping pending requests with reason and clear their contacts; enqueue all outcomes. |
| Reject | Owner only, effective PENDING; terminal REJECTED, reason, closed_at, clear contacts; borrower email intent. |
| Cancel pending | Borrower only, effective PENDING; set CANCELLED, actor and time; clear contacts; no claims. |
| Cancel confirmed | Either participant before handover and no-show deadline; reason required; set CANCELLED, delete all reservation claims for booking, clear contacts; notify other party. |
| Add block | Owner, permissible listing and future bounded dates; ensure no overlapping reservations; create missing BLOCK claims; reject overlapping live pending requests, clear contacts; enqueue borrower events. |
| Remove block | Owner, future bounded dates; delete BLOCK only; do not resurrect rejected requests. |
| Pause/archive | Owner, reconcile deadlines; archive rejects if still CONFIRMED/ACTIVE; set state, reject pending, clear contacts and enqueue; never delete committed bookings/claims. |
| Material listing edit | Owner, lock; protect commitments; price/max edits affect only new requests, existing requested quote/duration honored at approval. |
| Handover | Lock; confirm role/state/date, code, no other ACTIVE, no actual return today; consume code and set ACTIVE/actual_handover_at atomically. |
| Return | Lock; ACTIVE, borrower verifies lender's return code; set COMPLETED, actual_return_at=closed_at, consume code, clear contacts; delete only reserved scheduled days after actual IST return date. |
| Expire pending/no-show | Worker or action-time reconcile via same lock; status/time re-check; set EXPIRED reason, clear contacts, delete reservation claims for no-show, notify borrower (and lender if desired for confirmed no-show). |
| Review | Lock listing, validate COMPLETED and borrower, insert review; PK prevents duplicates. |
| Due/overdue intent | Worker takes same lock, rechecks ACTIVE and due date, inserts deduplicated outbox row. |

Overlap predicate for inclusive intervals: existing.start_date <= proposed.end_date AND existing.end_date >= proposed.start_date. Same-borrower pending overlap is service-enforced under listing lock; different borrowers may overlap. No btree_gist/exclusion constraint required for this MVP because bounded daily claims enforce committed conflicts and service serializes pending writes. Consider range exclusion if durations grow. A booking does not reserve simply by existing in bookings.

Illustrative reservation insert (inside transaction after checks, no ON CONFLICT):
```sql
INSERT INTO calendar_claims(listing_id, claim_date, claim_type, booking_id)
SELECT $1::uuid, $2::date + day_offset, 'RESERVATION', $4::uuid
FROM generate_series(0, $3::date - $2::date) AS g(day_offset);
```
Every day is inserted in one statement; enforce maximum 30 before execution. Check existing claims by listing_id and claim_date BETWEEN dates. Use conditional state updates WHERE id = $id AND status = expected and verify one row changed. Duplicate successful action returns existing state or conflict, no new outcomes. Exact HTTP idempotency contract deferred to API design; no general-purpose idempotency table. Duplicate request retries are protected by same-borrower overlap when prior request still pending, but arbitrary replay after terminal state is not globally exactly-once.

Physical handover checks independently of scheduled claims:
- target CONFIRMED and now IST date in [start_date,end_date].
- query another ACTIVE booking under listing lock; partial unique index independently disallows two ACTIVE rows even when their scheduled dates do not overlap.
- no COMPLETED booking for listing with actual_return_at >= IST today's start instant and < next day start instant. Use indexed timestamp range, not a function on every row. Check at action time even if calendar reserved.
- code validation and consumption atomic; do not transition first and verify later.

**ACID interview answer:** Atomicity = approval, claim insertion, conflict rejections and outbox all commit/rollback together. Consistency = composite PK, FK, status shape and partial uniqueness plus business rules. Isolation = row lock + READ COMMITTED fresh reads serialize competing listing actions, MVCC lets readers see committed snapshots. Durability = committed PostgreSQL state persists independent of app restart; backups and restore tests still needed. No distributed lock needed. Serializable isolation alternative needs retry handling and is unnecessary for well-defined per-item writer coordination.

## 8. Handover and return — 005_verification.sql

```sql
CREATE TABLE verification_codes (
    booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
    operation text NOT NULL CHECK (operation IN ('HANDOVER','RETURN')),
    generation integer NOT NULL DEFAULT 1 CHECK (generation >= 1),
    verifier_hmac bytea NOT NULL CHECK (octet_length(verifier_hmac) = 32),
    generated_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    failed_attempts smallint NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 5),
    budget_window_started_at timestamptz NOT NULL,
    budget_failed_attempts smallint NOT NULL DEFAULT 0
        CHECK (budget_failed_attempts BETWEEN 0 AND 15),
    CONSTRAINT verification_codes_pk PRIMARY KEY (booking_id, operation),
    CONSTRAINT verification_code_expiry_ck CHECK (
        expires_at > generated_at AND expires_at <= generated_at + interval '10 minutes'
    ),
    CONSTRAINT verification_code_consumption_ck CHECK (
        consumed_at IS NULL OR (consumed_at >= generated_at AND consumed_at < expires_at)
    )
);
```

Only two records per booking, one per operation; regenerate overwrites current verifier, increments generation, resets per-generation attempts, preserves cross-generation budget. No need for code-history table. Use cryptographically secure six-digit code including leading zeros; keyed HMAC-SHA-256 with server secret and unambiguous encoding of booking ID, operation, generation and code; compare constant-time. Plaintext returned once to authorized generator, never persisted/logged/email. Secret not in DB/source control (rotation invalidates existing challenges, regenerate). Ordinary hashing of a six-digit code is enumerable after database leak. Code commitment is mutual acknowledgment, not proof of physical possession.

Roles: confirmed borrower generates HANDOVER, lender verifies; active lender generates RETURN, borrower verifies. Verify authorization before counters; handover only on valid scheduled days, return any time ACTIVE. 10-minute expiry, regenerate after 60-second cooldown; at most five failed guesses per generation. Additional persistent budget of 15 failed guesses per booking/operation per fixed 24-hour window, starting with initial generation; reset budget only after full 24 hours, not on regeneration. This delegated limit prevents endless regeneration guesses while allowing recovery from lockout without permanent active-rental deadlock. Reject generation/verification when budget exhausted until window reset; supplement with user/IP rate limits for generation and verification. If generation expired or operation state invalid, no code attempt; respond generically without revealing verifier. For failed eligible comparison, increment both counters and COMMIT even when action response is error. On success mark consumed_at and update booking in the same transaction. No code reuse after consumption, supersession or state change. Use same listing lock first, then booking/code row; no independent code path can change lifecycle. Counter reset under lock, not from process memory. Terminal booking codes become unusable (can prune after retention period); consumed HMAC alone is not the code. Do not return verifier or counters publicly.

## 9. Reviews and durable notifications — 006_reviews_outbox.sql

```sql
CREATE TABLE reviews (
    booking_id uuid PRIMARY KEY REFERENCES bookings(id) ON DELETE RESTRICT,
    rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment varchar(1000),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notification_outbox (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
    recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    event_type text NOT NULL CHECK (event_type IN (
        'BOOKING_REQUESTED','BOOKING_CONFIRMED','BOOKING_REJECTED',
        'BOOKING_EXPIRED','BOOKING_CANCELLED','RETURN_DUE','RETURN_OVERDUE'
    )),
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN (
        'PENDING','CLAIMED','SENT','FAILED','UNCERTAIN','SKIPPED'
    )),
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    available_at timestamptz NOT NULL DEFAULT now(),
    claim_id uuid,
    lease_until timestamptz,
    sent_at timestamptz,
    last_error varchar(500),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT outbox_event_recipient_uq UNIQUE (booking_id, event_type, recipient_id),
    CONSTRAINT outbox_lease_ck CHECK (
        (status = 'CLAIMED' AND claim_id IS NOT NULL AND lease_until IS NOT NULL)
        OR (status <> 'CLAIMED' AND claim_id IS NULL AND lease_until IS NULL)
    ),
    CONSTRAINT outbox_sent_ck CHECK (
        (status = 'SENT' AND sent_at IS NOT NULL)
        OR (status <> 'SENT' AND sent_at IS NULL)
    )
);
CREATE INDEX outbox_ready_idx ON notification_outbox(available_at, id)
    WHERE status = 'PENDING';
CREATE INDEX outbox_lease_idx ON notification_outbox(lease_until, id)
    WHERE status = 'CLAIMED';
```

Review PK also FK directly enforces one per booking. Author and listing from booking; service verifies borrower, completed state; rating range DB. No two-way user rating, average column or additional user-review relationship. Calculate AVG(r.rating), COUNT(*) joining completed bookings by listing; show unrated if count zero. No review editing in MVP unless explicitly added later.

Outbox deliberately stores business-event reference, not raw email body/contact/code or arbitrary JSON. Templates use booking immutable details, reason/state and current recipient's private Google email at delivery (not contact-sharing consent; transactional app notifications). New request -> lender; acceptance/rejection/expiry -> borrower (confirmed no-show may also notify lender); confirmed cancellation -> other participant; return due and one overdue -> borrower, optional lender recipient if useful. Unique (booking_id,event_type,recipient_id) prevents duplicate intents for retries. One event type per lifecycle outcome fits no resurrection/no extensions. Use stable outbox UUID as provider idempotency key if supported. Email failure never rolls back booking. Dashboard reads DB status, no dedicated notification center.

### Worker persistence and delivery protocol

Every minute, single worker, bounded nonoverlapping ticks. Scan indexed pending_expires_at, confirmed end_date < IST today, ACTIVE due day/overdue; candidate reads do not hold booking locks; call booking service per listing with lock/recheck. Due reminder only on due day while ACTIVE; overdue only after due day while ACTIVE, once per recipient. If missed due day, do not send stale due reminder; overdue can still be produced. Dashboard effective status derives deadlines even if persisted states lag. Notification intents are durable; deadline scans reconstruct work from bookings, no jobs table needed.

Outbox claim in short DB transaction: select eligible PENDING attempts < 5 and available_at <= current time, ORDER BY available_at,id, LIMIT bounded batch FOR UPDATE SKIP LOCKED; set status CLAIMED, fresh claim_id, lease_until (e.g. 2 minutes, longer than bounded provider timeout), attempts += 1, commit. Claim small batches such that lease covers dispatch; preferably one at a time for MVP. Do not hold outbox row while acquiring listing locks. Recheck relevant booking status before dispatch (due reminder ACTIVE and due today; overdue reminder ACTIVE and past due). If no longer eligible, mark SKIPPED. Commit separate status update conditioned on matching claim_id and CLAIMED, so stale workers cannot overwrite new ownership. Email I/O outside DB transaction. On known success mark SENT; known transient failure with definitive non-delivery retries with backoff (e.g. 1, 2, 4, 8 minutes; max 5 attempts), definite permanent failure/exhaustion FAILED. For ambiguous timeout or worker crash/expired lease, mark UNCERTAIN and do not automatically resend without reliable provider deduplication. Log sanitized error class, not payloads. This avoids blind duplicates but may miss email; dashboard remains source of truth. If booking completes just after dispatch eligibility check, sent email cannot be recalled; do not knowingly send outdated reminders. Exactly-once external email delivery is not guaranteed. Terminal intents retained during MVP; cleanup policy can be designed later without breaking reminder deduplication.

## 10. Read queries, indexing and normalization

### Index plan and rationale

| Index/key | Supports |
|---|---|
| users.google_sub UNIQUE | Stable identity upsert/lookup |
| colleges lower(trim(name)) UNIQUE | Case-insensitive college deduplication |
| auth_sessions user / expires_at | Session list by user if needed, expiry cleanup |
| refresh_tokens token_hash UNIQUE | Constant-shape lookup; consumed hash detection |
| refresh_tokens(session_id,generation) UNIQUE; partial one-unconsumed | Rotation integrity and family cleanup |
| listings(owner_id,created_at,id) | Dashboard/history, incoming booking joins |
| published newest, price, college, category partial indexes | Marketplace sort/filter; index only discoverable rows |
| listing_images(listing_id,position) UNIQUE | Gallery order/max slots |
| bookings(listing_id,status,start_date,end_date) | Conflicts and state queries |
| bookings borrower/history, listing/history | Outgoing/incoming, reviews join |
| bookings pending same borrower partial | Duplicate pending overlap probe |
| bookings partial pending expiry, confirmed end, active due | Worker bounded deadline scans |
| bookings partial ACTIVE unique | Physical occupancy invariant and active query |
| bookings actual-return partial | Same-day handover guard |
| calendar_claims PK(listing_id,claim_date) | Fast range probe, uniqueness |
| calendar_claims partial(booking_id,claim_date) | Claim release by booking, history |
| reviews PK | Uniqueness; join by booking |
| outbox unique event recipient; ready and lease partial | Deduplication, polling, recovery |

PostgreSQL creates indexes for primary/unique keys; do not duplicate them. FK indexes are not automatic; index join/access paths used in MVP, no speculative index for every FK (e.g. cancellation actor, notification recipient, static category references in archived rows not hot deletion paths). B-tree composite leading column order matches filters. Partial index query must imply predicate; use literal known state in hot query SQL (parameterize user input, not arbitrary dynamic SQL). Avoid excessive indexes: they cost disk and writes. Use EXPLAIN (ANALYZE, BUFFERS) on realistic test data (ANALYZE executes query; avoid on production mutations). Start with title ILIKE '%term%' and escaped wildcards if literal search; ordinary B-tree won't accelerate leading wildcard, consider pg_trgm GIN only if measured. Bound search length, page sizes (e.g. 20 default, 50 max), allowlisted sort; deterministic ORDER BY created_at/id or price/id, college preference via explicit order key. OFFSET pagination initially, keyset when necessary. Avoid N+1 by fetching page/listing details and images/review aggregate with bounded joins or batched queries (aggregate separately to avoid multiplying reviews by images). Numeric columns selected as exact decimal strings.

Availability read: published listing and NOT EXISTS authoritative claims in requested range, optionally join bookings for stale confirmed no-show (effective expired) and account for current-day physical restrictions and today return. Effective pending/confirmed state derived from timestamps, booking claim read ignores any expired no-show claim pending cleanup; don't mutate on GET. Pending requests never hide calendar days. Future reservation calendar informational only; check under lock on request/approval. If requested date includes today, reject/mark unavailable when known active possession or actual return today; no indefinite future blocks for overdue. Search can additionally filter requested duration against current max. Dashboard queries by borrower or owner via listing, PENDING/CONFIRMED deadlines and derived overdue, not cached flags. Ratings calculated from reviews.

### Normalization

- 1NF: atomic values, no comma-separated photos/categories/blocked ranges, each image and each day claim its own row.
- 2NF: calendar_claims key (listing_id, claim_date), claim-specific data depends on whole key; verification code depends on (booking_id, operation). No listing title inside calendar claims.
- 3NF: college/category name in their directory tables; user attributes depend on user, listing attributes on listing; review author/listing recover via booking; no owner name, listing current price or rating redundantly copied into bookings/reviews. Auth token data belongs to generation, session facts to session.
- Intentional snapshots/derived data: quoted daily price is independent commercial fact at request time; generated total is enforced calculation; listing college records item's marketplace location; private consent snapshots are time-scoped agreement values cleared on closure; calendar claims materialize exclusive scheduling, maintained atomically; composite booking pair unique key is redundant logically but ensures same-listing FK. These are deliberate, not uncontrolled duplication.
- Avoid 3NF absolutism: historical price is not derivable from today's price. Don't denormalize aggregate ratings, availability bool, user role or duplicate lender ID.

### What the database guarantees versus service

| DB-enforced | Service-enforced under lock |
|---|---|
| PK/FK, cardinality references | Ownership, onboarding, participant role, contact visibility |
| Unique identity/token hash and session generation, at most one unconsumed token | OIDC validation, rotation sequence, expiry matching and replay revocation |
| One claim per listing/day, matching listing FK and claim type | Complete claim set, state-sync, dates in booking range, pending conflict rejection |
| Partial unique ACTIVE | Actual date and last-return guard; legitimate state transition |
| Duration ≤30 and ≥1, nonnegative price, generated total, state row shape | No date edits, future dates, lender max at creation, immutable quote, approved timestamp/expiry rules |
| Image unique position and max 5 | Min 1, contiguous order, media safety |
| Review once, rating 1–5 | Completed borrower review |
| Code operation unique, counter/expiry bounds | HMAC, authorized operation, rate-limit logic, consuming once |
| Unique outbox intent and status shape | Event creation atomic with transition, eligibility, delivery/retry behavior |

PostgreSQL CHECK evaluates row expressions (NULL can pass unless explicitly excluded); use NOT NULL / explicit null checks. It cannot guarantee cross-row temporal invariants. DB constraints are a safety net; no triggers for everything, and avoid writing outside designated services. Use restricted database role and no exposed public database access; all SQL params prepared/bound, dynamic ORDER BY only allowlisted.

## 11. Prisma integration and migrations

User-approved decision: Prisma ORM replaces pg-only access. The 12-table PostgreSQL DDL, business rules, constraints and indexes in this document remain the canonical relational design. The SQL sections are migration blueprints, not a second migration system. Pick a stable Prisma version at initialization, pin its package versions, and follow its official PostgreSQL adapter setup. Use a single shared Prisma instance per app/worker process with bounded pooling.

- Map models to existing snake_case table/column names with @@map/@map; use UUID, DATE, TIMESTAMPTZ, Decimal and Bytes native types appropriately. Keep DATE values as IST calendar labels at the API boundary (explicit UTC-midnight serialization if represented by JS Date).
- Use Prisma Client for ordinary CRUD, filters, joins and aggregates. For critical operations use prisma.$transaction(async (tx) => {...}) and pass tx into every repository; use tagged-template tx.$queryRaw for listing/session locks, DB clock and SKIP LOCKED; tx.$executeRaw or tx.$queryRaw for specialized SQL. No separate pg transaction or unsafe concatenated queries.
- Prisma commits when the callback returns and rolls back on throw. Return a typed business-failure outcome for token replay revocation, failed code counters, or reconciled expiries that must persist; only throw/translate to HTTP after commit. Unexpected failures throw and roll back.
- Preserve CHECK constraints, composite foreign keys, generated total_price, expression/partial unique indexes and deferrable image-position uniqueness from this design in migration SQL where schema representation is unavailable. Never weaken DB invariants to satisfy ORM limitations. In newer Prisma versions partial indexes may be expressible in the schema; still check generated DDL. Treat generated total_price as read-only; confirm its Prisma introspection/write behavior in the selected version, use a raw read projection if necessary. Never explicitly write a generated column. Validate migration drift and generated client behavior in the initialization phase.
- Use Prisma Migrate's migration history instead of a custom schema_migrations table or migrate.ts. Generate/review migration SQL, customize before application, commit it. Use prisma migrate dev during local development and prisma migrate deploy in CI/deployment; use prisma db pull for introspection when creating custom-first migrations and prisma generate to build client. Do not use db push for production or apply both independent migration systems. No edits to applied migrations; add forward migrations. Test every constraint and migration on fresh real PostgreSQL.

```text
backend/
  prisma/
    schema.prisma
    migrations/
      <timestamp>_initial_database/
        migration.sql
  src/
    db/
      prisma.ts
  tests/
    integration/
docs/
  REQUIREMENTS.md
  ARCHITECTURE.md
  DATABASE_DESIGN.md
  API_CONTRACTS.md
  DEVELOPMENT_PROGRESS.md
```

The initial migration may contain the six DDL sections in dependency order or be split into six Prisma migration directories. Reference categories are seeded in migration or idempotent seed, not both. Demo data separate. Apply migrations once before API/worker startup. PostgreSQL backups, private network and least privilege still apply. No application code or actual Prisma schema has been implemented yet.

## 12. Testing and interview preparation

Test real PostgreSQL with separate concurrent Prisma transactions, barriers/synchronization to prove contention, explicit rollback and final row counts. Important cases:
1. Concurrent overlapping approval A/B: exactly one CONFIRMED and all its claims present, other rejected; atomic notification intents.
2. Concurrent approval vs block; both directions; cannot get contradictory claims; no partial insert if a middle date conflicts.
3. Nonoverlapping approvals both succeed; same borrower overlapping live pending requests only one; different borrowers allowed.
4. Race approval/cancellation/pause/expiry: coherent state, no dangling claims, expiry measured after lock wait (including IST midnight).
5. No-show release; pending expiry enforced without worker; stale state read effective deadline.
6. Own rental rejected; non-owner mutation denied; pending borrower contact hidden; only approved participants consented methods; terminal contact cleared.
7. Listing price changes, quote unchanged; cannot edit rental dates or archive active/confirmed; image cardinality and order.
8. Simultaneous handovers including old overdue ACTIVE, at most one physical active; early return releases tomorrow onward; late return guard blocks same-day turnover; future confirmed stays intact.
9. Invalid code, wrong operation/role, expiry, replay, failed counters persist even if 4xx; generation cooldown; budget survives regeneration; correct state/code atomic.
10. Auth rotation one unconsumed token, concurrent refresh, known consumed token revokes only affected session, unknown token no revocation, absolute expiry, logout, CSRF and no JWT after revocation.
11. Review before COMPLETED/other borrower rejected, duplicate PK violation; notification rollback on booking abort, known retry, ambiguous delivery, overdue dedup and completed reminder suppression.
12. Test direct DB constraints with intentionally bad inserts. Use migrations on clean actual PostgreSQL, integration tests under CI. Unit mocks cannot demonstrate locking. No tests or performance benchmarks executed during this design phase.

**Interview talking points:**
- Why PostgreSQL? Relational integrity + ACID and explicit locking rather than trusting eventual cache consistency.
- Why both lock and uniqueness? Lock serializes read-check-write and conflicting status updates; uniqueness protects final storage even if concurrent inserts occur. Locking empty result sets doesn't protect unclaimed dates.
- Why not just overlap query? Two transactions can see same empty calendar; per-day rows turn temporal overlap into exact unique-key conflicts. Trade-off: up to 30 rows per booking vs more specialized range exclusion.
- Why a separate partial ACTIVE index? Scheduled bookings may be non-overlapping while previous rental is physically overdue.
- Why snapshots? Historical commitments must survive current listing edits; generated total cannot drift.
- Why separate sessions and token history? Revocation and reuse detection need relationship between rotation generations, not stored raw secrets.
- Why an outbox? ACID booking and durable intent, external email cannot participate in DB transaction. Best-effort delivery with explicit ambiguous-delivery outcome.
- Why Prisma with raw SQL? Type-safe CRUD speeds development while PostgreSQL-specific locking, integrity and concurrency remain explicit. No Redis/BullMQ needed for minute scheduling.

## 13. Minor decisions finalized in this phase

- Twelve domain tables plus Prisma-managed migration metadata. UUID keys; text states with checks; generated exact total; seeded categories and small college directory; no extensions required.
- Future personal blocking bounded to 90 inclusive days per operation and 365-day horizon. No block group/history table beyond daily claims. No general booking horizon added.
- Contact consent snapshots for selected methods per party, only live-state exposure, cleared at terminal. Recheck consented borrower values before approval; changed/withdrawn contact means cancel/rebook. No actual pickup timestamp/location fields beyond handover/return because coordination is external.
- Fixed 24-hour per-operation budget of 15 failed verification attempts across generations, in addition to HLD five guesses per code and 60-second generation cooldown. No permanent lockout of return.
- Material changes which could invalidate commitments disallowed during confirmed/active; published/paused listing image files managed outside transaction. No author editing of existing reviews in MVP.
- One PostgreSQL outbox with 5 maximum send attempts, short leases and uncertain terminal status; no durable jobs beyond outbox and indexed booking deadlines.
- No separate booking event audit table or general idempotency key store. State and reason/timestamps suffice for MVP history. Dates/quotes and owner immutable by designated write services.
- PostgreSQL 16+ baseline; verify exact deployed major. DDL and Prisma mapping have not been executed against PostgreSQL in this phase. Validate in Phase 5 initialization before implementing modules; do not claim concurrency tested until real integration tests pass.

References (official documentation; requirements/architecture remain product source of truth):
- Prisma customized migrations: https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/unsupported-database-features
- PostgreSQL constraints: https://www.postgresql.org/docs/18/ddl-constraints.html
- Explicit locking: https://www.postgresql.org/docs/18/explicit-locking.html
- Transaction isolation: https://www.postgresql.org/docs/18/transaction-iso.html
- Partial indexes: https://www.postgresql.org/docs/18/indexes-partial.html
- SELECT / SKIP LOCKED: https://www.postgresql.org/docs/18/sql-select.html
- RFC 9700 §4.14 (refresh token protection): https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14
- OWASP session management: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html

**Next:** Add this file to ChatGPT project sources and local docs/DATABASE_DESIGN.md, commit with REQUIREMENTS.md and ARCHITECTURE.md. Proceed directly to Phase 4 — API Design, using the three baseline documents to derive REST contracts, authorization, errors, CSRF/cookie paths, validation and idempotent response behavior. Do not start backend implementation before API contracts are finalized.
