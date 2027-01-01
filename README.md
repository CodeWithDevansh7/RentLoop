# RentLoop

RentLoop is a college-focused peer-to-peer rental marketplace for borrowing and lending items such as textbooks, calculators, electronics and project equipment. It provides reliable date-based reservations, verified handover and return, and a record of rental activity.

The system is designed around transactional consistency: concurrent requests must never double-book the same item, and a delayed background job must never compromise booking correctness.

**Live demo:** [rentloop-web.thankfulsmoke-e6b3657f.centralindia.azurecontainerapps.io](https://rentloop-web.thankfulsmoke-e6b3657f.centralindia.azurecontainerapps.io) *(scales to zero when idle, so the first request may take a few seconds to wake up)*

## Features

- Google sign-in, college onboarding, profiles and consent-based contact sharing.
- Searchable marketplace with image galleries, college/category/price/date filters and availability calendars.
- Listing management with publish, pause, archive and lender-blocked dates.
- Rental requests, lender approvals, rejections, cancellations and automatic expiry.
- Secure handover and return verification, overdue handling and immutable rental quotes.
- Borrower reviews, listing ratings, dashboard analytics and rental history.
- Transactional email notifications and scheduled reminders.
- Responsive React interface with light and dark themes.

Payments and physical coordination are external to the application.

## Technology stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS, shadcn/ui, React Router, Lucide |
| Backend | Node.js 26, Express 5, TypeScript, Zod |
| Database | PostgreSQL 17, Prisma ORM 7, Prisma Migrate, parameterized SQL |
| Authentication | Google OpenID Connect, OAuth 2.0, JWT, rotating opaque refresh tokens |
| Media and email | Cloudinary, Sharp, Brevo |
| Background processing | Scheduled worker (`--once` / loop), PostgreSQL transactional outbox, GitHub Actions cron |
| Testing and DevOps | Vitest, Supertest, Oxlint, Docker, Docker Compose, GitHub Actions, GitHub Container Registry |
| Production hosting | Azure Container Apps (Consumption, scale-to-zero), Neon PostgreSQL |

## System architecture

RentLoop uses a modular monolith backed by PostgreSQL. The API and background worker share the same backend code and Docker image but run as separate processes.

```mermaid
flowchart LR
    B[Browser] -->|HTTPS| A["Azure Container Apps\n(Express API + React SPA)"]
    A --> P[("Neon PostgreSQL")]
    A --> G[Google OIDC]
    A --> C[Cloudinary]
    W["GitHub Actions Cron\n(worker.js --once, every 15m)"] --> P
    W --> E[Brevo]
    R["GitHub Container Registry\n(ghcr.io)"] -.->|Docker image| A
    R -.->|Docker image| W
```

Express serves the compiled React application and REST API through one origin in production. Development uses Vite's API proxy. Controllers handle HTTP, services own business rules and transaction boundaries, and repositories use Prisma Client for database access.

## Rental lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> CONFIRMED: Approve and reserve
    PENDING --> REJECTED: Reject or conflict
    PENDING --> CANCELLED: Cancel
    PENDING --> EXPIRED: Pending deadline
    CONFIRMED --> ACTIVE: Verify handover
    CONFIRMED --> CANCELLED: Cancel
    CONFIRMED --> EXPIRED: No-show
    ACTIVE --> COMPLETED: Verify return
```

1. A borrower requests available dates and consents to sharing selected contact methods. The request captures the price quote but reserves nothing.
2. The lender approves the request. The server rechecks availability, creates exclusive calendar claims and rejects conflicting pending requests in one database transaction.
3. The borrower generates a handover code; the lender verifies it to activate the rental.
4. The lender generates a return code; the borrower verifies it to complete the rental.
5. The borrower may submit one review after completion.

Rental dates are inclusive and interpreted in Asia/Kolkata. Overdue is a derived condition of an active rental, not a separate booking status. A confirmed reservation that was never collected expires with the no-show reason.

## Key engineering decisions

### Concurrency and database integrity

- **Pessimistic locking:** approval and other listing-sensitive writes acquire a PostgreSQL row lock on the listing, then re-read current state under READ COMMITTED.
- **Exclusive claims:** a composite uniqueness invariant on listing and calendar date prevents overlapping confirmed reservations and lender blocks.
- **Atomic changes:** approval, claims, conflicting-request rejection and outbox intents commit or roll back together.
- **Physical availability:** a partial unique index prevents multiple ACTIVE rentals for one listing. Additional guards handle overdue items and prohibit same-day turnover after physical return.
- **Immutable pricing:** the booking stores a daily price snapshot; total price uses exact decimal arithmetic and inclusive duration.
- **Database authority:** custom migration SQL preserves checks, composite foreign keys, generated columns, partial/expression indexes and other native constraints.

The relational model includes users, colleges, sessions and refresh-token history, categories, listings/images, bookings, calendar claims, verification codes, reviews and notification outbox — twelve domain tables. Prisma handles routine queries; specialized SQL uses the same transaction client.

### Authentication and security

- Google authorization-code flow uses PKCE, state, nonce and validated OIDC claims.
- Application access JWTs have a 15-minute lifetime; sessions have a seven-day absolute lifetime.
- Refresh tokens are high-entropy opaque credentials stored as hashes. Rotation and reuse detection support server-side session-family revocation.
- HttpOnly authentication cookies, Secure attributes in production, exact Origin checks and session-bound CSRF protect cookie-authenticated writes.
- Participant and ownership checks restrict protected resources; contact details are disclosed only with explicit consent.
- Verification codes use keyed HMAC rather than plaintext storage, with expiry, cooldown and persistent attempt budgets.
- Helmet, scoped rate limits and safe logging provide additional protection.

### Transactional outbox and worker

Business transactions persist notification intents alongside booking changes. The worker claims ready rows using `FOR UPDATE SKIP LOCKED`, sends email outside database transactions, and conditionally finalizes the current claim.

The worker also reconciles expired requests and no-shows, schedules due/overdue reminders and removes expired sessions. A uniqueness constraint deduplicates notification intents; bounded retries handle definite transient delivery failures. Ambiguous delivery is recorded instead of blindly retrying. External email delivery is not guaranteed exactly once.

## API overview

Application endpoints are prefixed with `/api/v1`; the two health endpoints are unversioned. The API uses JSON responses, validated requests, pagination and structured errors.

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

Access shorthand: P = public; S = signed in; O = signed in and onboarded. Owner/party/role restrictions are enforced by the server. Unsafe authenticated operations require the CSRF and Origin checks; OAuth redirects have their own flow validation.

## Run locally

Prerequisites: Node.js 26.13.0, npm, Docker Desktop or another Docker installation, and Git.

### 1. Configure PostgreSQL

Create a root `.env` with local-only values:

```dotenv
POSTGRES_USER=rentloop
POSTGRES_PASSWORD=local_dev_password
POSTGRES_DB=rentloop
```

```bash
docker compose up -d db
```

The development database is exposed on loopback port 5433. Do not expose PostgreSQL publicly in production.

### 2. Configure and start the backend

Copy `backend/.env.example` to `backend/.env` and set the database URLs, app origin, Google OAuth callback, and independent application secrets. Generate four independent 32-byte hex secrets locally:

```bash
node -e "for (let i=0;i<4;i++) console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Use the four values for ACCESS_TOKEN_SECRET, CSRF_SECRET, OAUTH_FLOW_SECRET and VERIFICATION_SECRET. Register the local Google OAuth redirect URI `http://localhost:5173/api/v1/auth/google/callback`. Configure Cloudinary for uploads and Brevo for email delivery.

```bash
cd backend
npm ci
npm run db:generate
npm run db:migrate
npm run dev
```

### 3. Start the frontend

In a second terminal at the repository root:

```bash
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. The backend listens on port 5000.

### 4. Start background processing

In a separate terminal, with valid email provider configuration:

```bash
cd backend
npm run worker:dev
```

Never commit real environment files or credentials.

## Testing

The automated suite covers authentication, authorization, listing and booking operations, real PostgreSQL races and constraints, rental verification, reviews, dashboard counts, outbox delivery and frontend behavior.

Create a dedicated test database (once):

```bash
docker compose exec db psql -U rentloop -d rentloop -c "CREATE DATABASE rentloop_test;"
```

Set TEST_DATABASE_URL in the backend environment to the isolated database, then:

```bash
cd backend
npm run test:db:migrate
npm run lint
npm run typecheck
npm test
npm run build
```

For the frontend:

```bash
cd frontend
npm run lint
npm test
npm run build
```

The reported regression baseline is 480 backend and 178 frontend tests. GitHub Actions runs both suites against independently installed dependencies and a real PostgreSQL test service, then checks the production Docker build.

## Docker and deployment

```bash
docker build -t rentloop:local .
```

The multi-stage image runs as a non-root user and contains the compiled API, worker, built frontend and canonical migrations. Supply production secrets at runtime; never bake them into the image.

| Process | Command inside image |
| --- | --- |
| Migration (run before application startup) | `npm run db:migrate` |
| API and SPA | `node dist/server.js` |
| Worker (continuous loop) | `node dist/worker.js` |
| Worker (single scheduled tick) | `node dist/worker.js --once` |

### Production setup

RentLoop is deployed using a low-cost, scale-to-zero architecture built around the same Docker image:

- **Web app (API + React SPA):** Hosted on **Azure Container Apps** (Consumption plan, `minReplicas: 0`, `maxReplicas: 1`, target port `5000`, `0.25 vCPU / 0.5 GiB`). Serves frontend and API from one HTTPS origin so HttpOnly cookies, Google OAuth and CSRF protection work without cross-origin workarounds.
- **Database:** Hosted on **Neon PostgreSQL** with Prisma migrations applied via `npm run db:migrate`.
- **Container registry:** Published to **GitHub Container Registry** (`ghcr.io/codewithdevansh7/rentloop:latest`).
- **Media & email:** **Cloudinary** for listing images and **Brevo** for transactional emails.
- **Background worker:** Runs every 15 minutes via `.github/workflows/worker.yml` (**GitHub Actions** cron + manual `workflow_dispatch`), pulling the production image and executing `node dist/worker.js --once` with encrypted repository secrets. This avoids running an always-on worker container and avoids Azure Express environment limitations for Container Apps Jobs.

> **Note:** GitHub Actions scheduled runs may be delayed slightly during peak load, and public repositories pause scheduled workflows after 60 days without commits.

### Redeploying changes

1. Commit and push changes to GitHub.
2. Rebuild and push the image:

```bash
docker build -t ghcr.io/codewithdevansh7/rentloop:latest .
docker push ghcr.io/codewithdevansh7/rentloop:latest
```

3. Restart or update the `rentloop-web` Container App revision in Azure to pull the new image. The GitHub Actions worker picks up the latest image automatically on its next scheduled run.

**Deployment status:** live at [rentloop-web.thankfulsmoke-e6b3657f.centralindia.azurecontainerapps.io](https://rentloop-web.thankfulsmoke-e6b3657f.centralindia.azurecontainerapps.io).

## Repository structure

```text
RentLoop/
├── backend/
│   ├── prisma/             # Schema and canonical migrations
│   ├── src/                # HTTP API, modules, database and worker
│   ├── tests/              # Unit and integration tests
│   └── package.json
├── frontend/
│   ├── src/                # React pages and components
│   ├── public/             # Static assets
│   └── package.json
├── .github/workflows/      # CI and scheduled background worker (worker.yml)
├── Dockerfile
├── compose.yaml
└── README.md
```

## Scope and limitations

The marketplace does not process payments, deposits, delivery or disputes. College affiliation is self-reported. The initial rate limiter is in-process, and the database remains the source of truth without a distributed cache. External notification delivery is best effort even though notification intents are durable.
