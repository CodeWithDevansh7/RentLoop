# RentLoop — Development Progress

**Last updated:** 2026-12-25 (Day 3)  
**Status:** Phase 6 implementation and browser verification reported complete; final regression results and Git commit awaiting local confirmation. Phase 7 is next.

## Completed Phases

- [x] Phase 1 — Requirements and Planning
- [x] Phase 2 — High-Level System Design
- [x] Phase 3 — Database Design
- [x] Phase 4 — API Design and Contracts
- [x] Phase 5 — Project Initialization and Development Environment Setup
- [x] Phase 6 — Authentication and Onboarding 

## Upcoming Phases

- [ ] Phase 7 — Listings and Availability
- [ ] Phase 8 — Booking Engine and Concurrency Control
- [ ] Phase 9 — Handover, Return and Rental Lifecycle
- [ ] Phase 10 — Frontend Integration
- [ ] Phase 11 — Reviews, Notifications and Background Jobs
- [ ] Phase 12 — Testing, Docker and CI/CD
- [ ] Phase 13 — Deployment and Documentation

## Environment Decisions

| Component | Configuration |
|---|---|
| Runtime | Node.js v26.13.0 LTS; npm v11.20.0 |
| Development | Windows, VS Code, PowerShell |
| Repository | Single Git repository; independent frontend and backend packages and lockfiles |
| Frontend | http://localhost:5173 |
| Backend | http://localhost:5000 |
| Container engine | Docker Desktop with WSL2 |
| PostgreSQL | 17.12; development database rentloop; isolated test database rentloop_test |
| Database access | Windows host 127.0.0.1:5433 → container port 5432 |
| Time handling | Database timezone UTC; inclusive rental calendar dates interpreted in IST |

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

- [x] Configured Google Cloud OAuth web application and registered same-origin callback at http://localhost:5173/api/v1/auth/google/callback.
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

- [ ] Execute/confirm the four final real PostgreSQL regression tests: hash storage and unchanged expiry, invalid CSRF and consumed-token probe without revocation, reuse isolation across devices, and expired-session refresh rejection.
- [ ] Execute/confirm two final frontend tests: missing access with invalid probe does not refresh, and session switches prevent stale protected writes.
- [ ] Confirm backend lint, application and test type checking, build and complete test suite.
- [ ] Confirm frontend lint, production build and complete test suite.
- [ ] Record actual final test totals (planned totals from the guided implementation: 127 backend and 8 frontend; not independently verified).
- [ ] Review staged changes for secrets, confirm clean diff, and commit Phase 6.
- [ ] Mark Phase 6 complete above after the final gate passes; synchronize updated tracker with project sources.

## Implemented API Surface through Phase 6

All authentication and catalog routes are under /api/v1 unless otherwise noted.

| Method | Path | Purpose |
|---|---|---|
| GET | /health/live | Liveness (unversioned) |
| GET | /health/ready | Database/schema readiness (unversioned) |
| GET | /auth/google | Start Google OAuth |
| GET | /auth/google/callback | Validate callback and establish application session |
| GET | /auth/session | Read-only session probe |
| POST | /auth/refresh | Rotate refresh generation |
| POST | /auth/logout | Revoke current family and clear cookies |
| GET | /users/me | Private current profile |
| PATCH | /users/me | Profile update and onboarding |
| GET | /colleges | Searchable paginated college directory |
| GET | /categories | Seeded marketplace categories |

The finalized API_CONTRACTS.md remains authoritative. No changes to the canonical database schema or migrations were required in Phase 6.

## Reusable Backend Conventions for Phase 7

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
- Configure Cloudinary and transactional email when their modules are implemented.
- Keep readiness migration requirements synchronized with future schema changes.
- Preserve canonical custom migration SQL; never use db push for production.
- Booking lifecycle, availability concurrency, outbox, review and verification-code invariants remain to be implemented and tested.
- Final marketplace frontend design, OpenAPI documentation, production least privilege, Docker packaging, CI/CD and deployment remain pending.

## Next Development Session — Day 4

**Phase 7 — Listings and Availability**

1. Implement listing DTOs, validators and repository/service boundaries.
2. Configure Cloudinary with bounded, validated image upload and cleanup.
3. Implement listing creation, editing, gallery and status lifecycle with ownership authorization.
4. Implement public discovery, filters, sort and bounded pagination.
5. Implement availability queries and lender-blocked days using database-backed calendar claims and listing-row locks.
6. Add real PostgreSQL authorization, constraint and concurrency tests.
7. Verify and commit incrementally; update this tracker.

Follow finalized business rules and endpoint contracts. Avoid architectural changes without a genuine implementation issue.

## Source of Truth

- REQUIREMENTS.md v1.1
- ARCHITECTURE.md v1.2
- DATABASE_DESIGN.md v1.1
- API_CONTRACTS.md v1.0

Update this tracker after each implementation step. Keep finalized technical decisions version-controlled and synchronize major phase checkpoints with project sources.
