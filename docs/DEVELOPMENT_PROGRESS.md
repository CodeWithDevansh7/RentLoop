RentLoop — Development Progress
Status: Phase 6 — Authentication and Onboarding (In Progress)
Last updated: 2026-12-25 (Day 3)
Completed Phases
- [x] Phase 1 — Requirements and Planning
- [x] Phase 2 — High-Level System Design
- [x] Phase 3 — Database Design
- [x] Phase 4 — API Design and Contracts
- [x] Phase 5 — Project Initialization and Development Environment Setup
Current Phase — Authentication and Onboarding
- [x] Configure Google Cloud project, OAuth audience,
      development client credentials and callback URI.
- [x] Install authentication dependencies and verify
      Google OIDC discovery and ESM compatibility.
- [ ] Verify real Google OAuth credential exchange.
- [ ] Implement authorization-code flow with OIDC, state, nonce and PKCE.
- [ ] Implement Google identity upsert and application session creation.
- [ ] Implement access JWT signing and verification (15-minute maximum).
- [ ] Implement opaque refresh tokens, hashing, rotation, reuse detection and session revocation (7-day absolute lifetime).
- [ ] Implement HttpOnly cookies, exact Origin checks and session-bound CSRF protection.
- [ ] Implement session probe, refresh, logout and authentication middleware.
- [ ] Implement profile, college onboarding and onboarding guard.
- [ ] Add authentication and onboarding integration tests, including concurrent refresh.
- [ ] Verify Google sign-in end to end and update API documentation.
Upcoming Phases
- [ ] Phase 7 — Listings and Availability
- [ ] Phase 8 — Booking Engine and Concurrency Control
- [ ] Phase 9 — Handover, Return and Rental Lifecycle
- [ ] Phase 10 — Frontend Integration
- [ ] Phase 11 — Reviews, Notifications and Background Jobs
- [ ] Phase 12 — Testing, Docker and CI/CD
- [ ] Phase 13 — Deployment and Documentation
Environment Decisions
Component	Configuration
Runtime	Node.js v26.13.0 LTS; npm v11.20.0
Development	Windows, VS Code, PowerShell
Repository	Single Git repository; independent frontend and backend packages and lockfiles
Frontend	http://localhost:5173
Backend	http://localhost:5000
Container engine	Docker Desktop with WSL2
PostgreSQL	17.12; development database rentloop; isolated test database rentloop_test
Database access	Windows host 127.0.0.1:5433 → container port 5432
Time handling	Database timezone UTC; inclusive rental calendar dates interpreted in IST
Implementation Decisions — Phase 5
Backend and Frontend
- Express 5, TypeScript 6, strict compiler configuration, ESM and NodeNext module resolution; tsx for development and tsc for production builds.
- Separate app.ts and server.ts for testability; server startup handles listen errors.
- React, Vite, TypeScript, Tailwind CSS via Vite plugin, shadcn/ui (neutral base theme), React Router declarative mode and Lucide React.
- Configured @/ aliases and Vite proxy for /api and /health; browser requests use the same origin in development.
- Oxlint used for backend and frontend; targeted exception for shadcn's generated buttonVariants export.
- Development and production builds verified.
PostgreSQL and Docker
- Official PostgreSQL 17.12 image managed through Docker Compose; use PostgreSQL 17 in local development, CI and production.
- Local user rentloop; database published only on loopback port 5433, leaving the existing Windows port 5432 installation untouched.
- Persistent postgres_data named volume, pg_isready health check and unless-stopped restart policy.
- Container health, mapped port and authenticated connection verified.
Prisma and Database Integrity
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
Configuration and HTTP Foundation
- Centralized typed, immutable Zod 4 configuration with fail-fast validation; root Compose and backend environment files separated. Only placeholder .env.example files are committed.
- Independent 256-bit secrets for access JWT, CSRF, OAuth flow and rental verification; exact application origin and callback validation; HTTPS and Google credentials required in production.
- Helmet security headers with local-development settings; server-generated UUID request IDs, safe structured logging, consistent API error envelopes, AppError, centralized error middleware and JSON 404 responses.
- Independent GET /health/live and GET /health/ready endpoints; readiness uses bounded database queries and checks required migrations. Database outage and recovery verified.
- Feature-specific authentication, authorization, throttling, route-level body parsing and provider validation will be added with each module.
Automated Testing
- Vitest and Supertest configured with six initial integration tests for liveness, readiness, request IDs/security headers, standardized errors and seeded categories/colleges.
- Tests use isolated rentloop_test database with the same migrations, guarded database-name validation and independent test secrets.
- Backend lint, type checking, production build and initial integration tests reported verified.
- Cross-file test parallelism disabled initially; concurrent transaction tests will execute inside relevant integration tests.
Open Implementation Notes
- Google OAuth credentials and provider integration are next; Cloudinary/email credentials and feature-specific checks are pending their respective modules.
- Keep readiness migration requirements synchronized with future schema changes.
- Preserve the custom migration SQL when reviewing ORM-generated changes; Prisma does not express every PostgreSQL constraint.
- Initial smoke tests do not establish correctness of refresh-token rotation, booking concurrency, lifecycle transitions or the outbox. Add real PostgreSQL integration tests as these features are implemented.
- Production privileges, Docker packaging, CI/CD, deployment and OpenAPI completion remain pending.
Source of Truth
- REQUIREMENTS.md v1.1
- ARCHITECTURE.md v1.2
- DATABASE_DESIGN.md v1.1
- API_CONTRACTS.md v1.0
Update this tracker after each implementation task. Keep finalized technical decisions version-controlled and synchronize major phase checkpoints with the project sources.