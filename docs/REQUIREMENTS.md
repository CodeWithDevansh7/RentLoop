# RentLoop — Software Requirements Specification

**Version:** 1.1  
**Status:** Requirements baseline frozen for MVP (v1.1: user-approved Prisma adoption; business scope unchanged)  
**Deadline:** 9–10 development days  
**Audience:** Development, testing, project documentation and interview preparation

## 1. Product purpose

RentLoop is a peer-to-peer rental and resource-sharing marketplace primarily for college students. Students often need textbooks, calculators, project equipment, cameras and electronics temporarily, while other students own underutilized resources. Informal sharing via friends and group chats lacks structured discovery, availability, booking and accountability.

RentLoop provides searchable listings, reliable date-based booking, verified handover and return workflows, and rental history. Reduce unnecessary purchases and improve resource utilization without becoming a payment or delivery platform.

**Engineering focus:** booking consistency, concurrency control, transactions, constraints, authorization and lifecycle management. The application should be maintainable, explainable in interviews and deployable within the deadline.

## 2. Target users and access

- A college-first marketplace open to anyone with a Google account; college affiliation is self-reported, not institutionally verified.
- College is required during onboarding. Signed-in users see their own college first and can browse and rent from any other college.
- Guests can browse published listings, item details, prices, search, filter and check date availability.
- Sign-in and completed onboarding are required for listing management, booking and dashboards.
- One account can act as both lender and borrower; roles are contextual, not separate account types.
- No admin dashboard in the demonstration MVP. Broader public operation would require moderation and abuse-handling processes.

## 3. Functional requirements

### FR-01 Authentication and profiles
- Google OAuth 2.0 / OpenID Connect only; automatically register first-time users, identify returning users by stable Google subject identifier (sub).
- Store application user information in PostgreSQL; do not retain Google access or refresh tokens unless genuinely required.
- Issue application JWT sessions via HttpOnly cookies with appropriate Secure, SameSite, expiry and CSRF protection; validate OAuth state and appropriate OIDC claims.
- Support logout, protected routes and resource-level authorization.
- Required profile details: Google name and email, selected college. Optional profile picture, phone, bio, department/branch and graduation year.
- Phone is optional and unverified; no SMS OTP service.
- Private contact details are never public. Booking participants may share contact information with consent only during confirmed and active bookings. Email is the fallback; obtain consent to an available contact method for coordination before commitment.
- Provide external email, call and WhatsApp links as applicable. No built-in chat.
- Preferred pickup location is visible before booking; actual location/time can differ and is mutually agreed externally. Encourage public campus locations, not private residential addresses.

### FR-02 Listing management
- Each listing represents exactly one physical item. Identical units require separate listings.
- Required: title, description, category, condition, daily price (INR, nonnegative), preferred pickup location, 1–5 images. College is populated from the lender's profile. Optional usage instructions.
- First image is the cover. Validate supported image formats and reasonable upload sizes.
- Categories: Books & Study Materials; Calculators & Academic Instruments; Electronics & Accessories; Project & Lab Equipment; Cameras & Photography; Sports Equipment; Others.
- Conditions: Like New, Good, Fair, Poor (functional).
- Global duration minimum 1 day, maximum 30 days; lender may specify a shorter maximum.
- Only owners can create, edit, pause, republish or archive their listings.
- States: PUBLISHED (discoverable and open to requests), PAUSED (hidden, no new requests), ARCHIVED (removed from marketplace, historical records retained).
- Pausing/archiving automatically rejects pending requests. Pausing preserves confirmed and active bookings. Archiving is prohibited while confirmed or active bookings exist.
- Price changes apply only to future requests. Material listing changes must not invalidate existing commitments.
- No hard deletion of listings with rental history.

### FR-03 Search and availability
- Browse, search by title/name, filter by category, college, price and requested date availability; paginate results.
- Sort by newest and price ascending/descending.
- Published items are available by default except dates reserved by bookings or manually blocked by the lender.
- Lenders can add/remove future personal-use blocked date ranges. Cannot block overlapping confirmed/active reservations.
- New requests cannot overlap confirmed/active reservations or blocked dates. Blocking dates automatically rejects conflicting pending requests.
- Recheck availability at approval; the displayed calendar is informative, not a guarantee.
- The authoritative availability source is PostgreSQL, not cache.

### FR-04 Booking requests and pricing
- No instant booking. Requests begin PENDING and require manual lender approval/rejection.
- Inclusive calendar dates in IST (Asia/Kolkata); start date cannot be past, end date cannot precede start; same-day rentals allowed.
- Duration = end date minus start date + 1. Total = daily price x duration.
- Support free sharing and paid rentals. Price and quoted total are fixed at request submission.
- Payments settled externally via mutually agreed method; no collection, verification, commission, deposit, late fees or automated refunds.
- No booking date edits or extensions in MVP; cancel and rebook if eligible.
- Users cannot rent their own listings. A borrower cannot have overlapping pending requests for the same item.
- Pending requests do not reserve inventory; overlapping requests from different borrowers are permitted.
- Pending expiry: earlier of 48 hours after creation and end of scheduled pickup day (IST). Expired requests must not be approved even if a background job has not yet updated the state.

### FR-05 Booking approval and consistency
- Only listing owner can accept/reject pending requests.
- Acceptance changes status to CONFIRMED and reserves dates; overlapping pending requests are automatically rejected with a conflict reason.
- Manual and automatic rejection reasons are distinguishable; notify affected borrowers.
- Approval and rejection of conflicting requests must be atomic. A cancelled confirmed booking does not restore previously rejected requests.
- Concurrent overlapping approvals must not both succeed; concurrent date-blocking and approval must not produce conflicting reservations.
- Authorization, expiry, listing status and availability are rechecked at approval.
- Repeated operations must not generate duplicate reservations, state transitions or notifications.

### FR-06 Cancellation
- Borrower can cancel PENDING requests; lender rejects them instead.
- Either authorized participant can cancel CONFIRMED bookings before verified handover. Confirmed cancellation requires a reason.
- Suggested reasons: emergency, item obtained elsewhere, no longer needed, schedule conflict, item unavailable/damaged, other (written explanation).
- Record cancellation actor, time and reason; release reserved dates and notify the other party.
- ACTIVE or terminal bookings cannot be cancelled. No cancellation penalties.

### FR-07 Handover, return and overdue rentals
- CONFIRMED -> ACTIVE: borrower provides an internally generated six-digit handover code, lender verifies it.
- ACTIVE -> COMPLETED: lender provides a separate six-digit return code, borrower verifies it.
- Codes are scoped to booking and operation, one-time use, expiring, protected from brute-force attempts, and invalidated on regeneration. Only authorized participants can access/verify them in their designated role. Exact expiry, secure storage and attempt limits are decided in security design.
- Record actual handover and return times. Codes express mutual acknowledgment, not physical proof or dispute resolution.
- Handover allowed during scheduled rental dates only; an uncollected confirmed booking expires after the rental period (no-show).
- No more than one physically active rental for a listing, regardless of scheduled date overlap.
- An overdue rental remains ACTIVE and is flagged when the scheduled return day passes. Do not extend dates, automatically reschedule or cancel other bookings.
- Future confirmed bookings remain unchanged, but handover is blocked while a previous rental is active. Parties may cancel their affected confirmed booking.
- Early return completes the booking and frees remaining scheduled dates beginning the day after actual return. No same-day turnover or automatic price adjustments.
- For a late return, the actual return day also remains unavailable for a new handover; subsequent bookings can be fulfilled within their remaining valid dates, subject to availability.
- Contact access ends when bookings reach terminal states; previously shared contact information cannot be recalled.

### FR-08 Notifications
- Email and dashboard state provide MVP notifications; no dedicated notification center.
- Notify lender of new request, borrower of acceptance/rejection/expiry, and other participant of confirmed cancellation.
- Send return reminder on scheduled due date and one overdue reminder; notify affected participants where needed.
- Do not send outdated reminders after completion. Prevent duplicate reminders and handle delivery failure separately from the booking transaction.
- Notification delivery is best-effort; failure must neither roll back nor invalidate a successful booking.
- Scheduled jobs reconcile expired pending requests, confirmed no-shows, and reminders. Correctness checks at action time must not depend on job timeliness.

### FR-09 Reviews
- Only the actual borrower can review a listing after a COMPLETED rental; maximum one review per booking.
- Rating 1–5, optional written comment. No self-review or unauthorized review.
- Display aggregate listing rating; no two-way ratings for MVP.

### FR-10 Dashboard and history
- View and manage own listings, incoming/outgoing requests, confirmed bookings, active/overdue rentals and completed/terminal booking history.
- Show booking details, permitted contact information, relevant actions and state-dependent controls.
- Preserve historical booking records even if the listing is paused or archived.

## 4. Booking lifecycle

| State | Meaning | Permitted next state(s) |
| --- | --- | --- |
| PENDING | Awaiting lender decision; no reservation | CONFIRMED, REJECTED, CANCELLED, EXPIRED |
| CONFIRMED | Approved; requested dates reserved | ACTIVE, CANCELLED, EXPIRED (no-show) |
| ACTIVE | Handover verified; item in borrower possession | COMPLETED |
| COMPLETED | Return verified; review eligible | None |
| REJECTED | Manually or automatically rejected | None |
| CANCELLED | Cancelled before handover | None |
| EXPIRED | Request expired or confirmed booking not collected | None |

Overdue is a derived condition, not an eighth state. Completed bookings retain historical occupancy records; remaining dates are released following the actual return day. A pending request is not a reservation.

For inclusive scheduled intervals, overlap occurs when startA <= endB AND startB <= endA. This rule alone does not ensure physical availability during overdue rentals.

## 5. Permissions

| Action | Guest | Registered user (onboarded) | Resource-level condition |
| --- | --- | --- | --- |
| Browse/search/view marketplace | Yes | Yes | Published listings only |
| Create listing | No | Yes | Own new item |
| Edit/pause/archive/block dates | No | Yes | Listing owner, eligible state |
| Create booking | No | Yes | Another person's listing, available dates |
| Approve/reject | No | Yes | Listing owner, eligible pending booking |
| Cancel booking | No | Yes | Authorized participant per cancellation rules |
| Verify handover | No | Yes | Lender, valid borrower code |
| Verify return | No | Yes | Borrower, valid lender code |
| View private booking contacts | No | Yes | Participant, permitted state and consent |
| Submit review | No | Yes | Actual borrower, completed rental, no duplicate |
| Access private dashboard/history | No | Yes | Own records only |

## 6. Non-functional requirements

- Consistency: no overlapping confirmed/active reservations for a given item; no conflicts with blocked dates; no multiple active physical rentals. Use database constraints and concurrency-safe operations where appropriate.
- Security: resource-level authorization, secure cookies, OAuth state validation, CSRF protections, parameterized SQL, input validation, upload limits, rate limits for sensitive operations, no secrets in source control. Protect nonpublic contact details.
- Reliability: booking outcomes independent of notification delivery; failed multi-step critical operations roll back; jobs and repeated actions should be safe to retry.
- Performance: target typical API response times below 500 ms under normal MVP load (excluding external services); a target, not a measured SLA. Pagination, appropriate indexing and pooling.
- Maintainability: modular monolithic backend, clear separation of responsibilities, readable TypeScript, versioned migrations.
- Usability: responsive UI, predictable booking flows, meaningful loading/error/empty states.
- Recoverability and observability: persistent records, appropriate database backup strategy, useful logs without leaking secrets or private details.
- Testability: automated unit and integration tests covering critical authorization, booking constraints, race conditions and lifecycle operations.

## 7. Critical acceptance tests

1. New Google user can onboard; returning Google subject maps to the same user.
2. Guests can browse but cannot create listings or booking requests.
3. Non-owner cannot modify a listing or approve its bookings.
4. Own-item, invalid-date, blocked-date, overlapping-reservation and duplicate overlapping pending requests are rejected.
5. Concurrent approvals of overlapping requests allow only one successful confirmation; non-overlapping valid approvals can succeed.
6. Date-blocking and approval cannot create incompatible reservations, even concurrently.
7. Approval atomically rejects conflicting pending requests; non-conflicting requests remain pending.
8. Approval competing with expiry, cancellation or pause respects valid state and time; no illegal transitions.
9. Existing quoted rental price survives listing price change.
10. Cancelling confirmed booking releases dates and preserves history; active cancellation is denied.
11. Invalid, expired, reused, wrong-operation or unauthorized verification code is rejected; valid codes transition exactly once.
12. Two simultaneous handovers cannot create two ACTIVE rentals for one item.
13. Overdue rentals block subsequent handover until completion; early returns release future days as defined; actual return day cannot be reused.
14. No-show bookings expire; pending expiry is enforced even when jobs are delayed.
15. Review before completion or duplicate review is rejected.
16. Contact info is not publicly exposed or exposed to unrelated users; consent and booking status are respected.
17. Failed email delivery does not corrupt booking state; repeated job execution does not duplicate reminders.
18. Pausing/archiving preserves history and rejects pending requests; archiving with active/confirmed rentals is denied.

## 8. MVP scope and technology guardrails

**Must deliver:** authentication, profiles, listing management, search/availability, booking engine, verified handover/return, dashboard, reviews, booking notifications/reminders, critical automated tests, deployment and documentation.

**Optional only after core MVP:** favourites, AI-assisted listing descriptions, additional caching and advanced search.

**Out of scope:** payment gateway, wallet, deposits, commissions, automated fees, delivery, maps/geolocation scheduling, built-in chat, dispute resolution, full admin dashboard, mobile app, multi-quantity inventory, waitlists, booking extensions, advanced AI, microservices, Kafka and Kubernetes.

### Stack baseline
- Frontend: React, Vite, TypeScript, Tailwind CSS, shadcn/ui, React Router, Lucide React.
- Backend: Node.js, Express, TypeScript, REST, Zod; suitable OAuth/OIDC library such as Passport where appropriate.
- Database: PostgreSQL, Prisma ORM and Prisma Migrate with connection pooling; parameterized raw SQL through Prisma for advanced PostgreSQL locks, constraints and queries.
- Image storage: Cloudinary; email service for transactional notifications.
- Background processing: scheduled jobs initially; Redis/BullMQ only if justified. PostgreSQL remains the booking source of truth.
- Testing/documentation: Vitest, Supertest, Swagger/OpenAPI.
- DevOps: Git/GitHub, Docker, Docker Compose, GitHub Actions, cloud deployment. Nginx only if deployment needs it.

Architecture, exact database schema, API contracts and library choices will be finalized in subsequent design phases. Avoid unnecessary abstractions.

## 9. Development roadmap (10 days)

| Day | Focus | Deliverable |
| --- | --- | --- |
| 1 | Final requirements, high-level design, database design, API design, project initialization | Technical blueprint and running skeleton |
| 2 | OAuth, sessions, users, onboarding, authorization and tests | Working authentication |
| 3 | Listing CRUD, image uploads, discovery, filters and blocked dates | Marketplace backend |
| 4 | Request, price calculation, acceptance/rejection, cancellation and state validation | Normal booking flow |
| 5 | Transactions, constraints, concurrent approval/date-blocking, conflict handling and tests | Reliable booking engine |
| 6 | Verification codes, handover, return, overdue handling and lifecycle tests | Physical rental lifecycle |
| 7 | Dashboard, marketplace UI and end-to-end integration | Usable frontend/backend MVP |
| 8 | Reviews, email notifications, expiry and return-reminder jobs | Feature-complete MVP |
| 9 | Integration/security tests, Docker, Compose, CI and OpenAPI | Tested, containerized application |
| 10 | Deployment, production verification, README, demo and interview preparation | Resume-ready project |

Frontend work may start on Day 3 with coding-agent assistance and continue alongside backend work. Tests are incremental, not deferred exclusively to Day 9. If only nine days are available, cut optional polish and nonessential extras first; do not compromise core consistency, security or critical tests.

## 10. Project documentation and working agreement

- Requirements baseline: docs/REQUIREMENTS.md.
- Subsequent documents: docs/ARCHITECTURE.md, docs/DATABASE_DESIGN.md, docs/API_CONTRACTS.md, docs/DEVELOPMENT_PROGRESS.md.
- At the end of each major phase, remind the developer to add the finalized document to the ChatGPT project sources and version-control it in the repository.
- Developer writes backend incrementally with mentorship, explanations, code review and debugging; frontend implementation can receive extensive coding-agent assistance.
- Discuss significant architectural changes before adoption; delegate small product choices to minimize deadline risk.
- This document records the approved requirements plus delegated simplifications (including listing pause/archive behavior, reviews, notification scope, no-show and early-return handling). Practical boundary clarifications such as consent for an available contact method and no same-day turnover after late return are included for consistent implementation.
- Update the baseline explicitly if a requirement changes. Later approved architecture, schema and API documents govern implementation details.
