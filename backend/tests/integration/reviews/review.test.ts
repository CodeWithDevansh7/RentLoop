import request from "supertest";
import { randomUUID } from "node:crypto";

import {
    describe,
    expect,
    it,
    beforeEach,
    afterEach,
} from "vitest";

import prisma from "../../../src/db/prisma.js";
import app from "../../../src/app.js";
import { env } from "../../../src/config/env.js";

import {
    createLoginSession,
} from "../../../src/modules/auth/auth.service.js";

import {
    authCookieService,
} from "../../../src/modules/auth/auth.dependencies.js";

import {
    readDatabaseClock,
} from "../../../src/modules/listings/listing.transaction.js";

import {
    parseDateOnly,
    formatDateOnly,
} from "../../../src/utils/calendar-date.js";

import {
    getListingReviews,
} from "../../../src/modules/reviews/review.service.js";



let ownerId: string;
let borrowerId: string;
let unrelatedId: string;

let listingId: string;
let listingTitle: string;
let collegeId: string;

let today: string;
let userIds: string[];

// ====================
// Helpers
// ====================

async function createUser() {
    const unique = randomUUID();

    const user = await prisma.user.create({
        data: {
            googleSub: unique,
            email: `${unique}@example.test`,
            name: "Review Test User",
            collegeId,
        },
    });

    userIds.push(user.id);

    return user.id;
}

function day(offset: number): string {
    const date = parseDateOnly(today);

    date.setUTCDate(date.getUTCDate() + offset);

    return formatDateOnly(date);
}

async function loginFor(userId: string) {
    const user = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
            googleSub: true,
            email: true,
            name: true,
            avatarUrl: true,
        },
    });

    return createLoginSession(user);
}

type TestLogin = Awaited<ReturnType<typeof loginFor>>;

function cookie(login: TestLogin): string {
    const names = authCookieService.names;

    return [
        `${names.access}=${login.accessToken}`,
        `${names.csrf}=${login.csrfToken}`,
    ].join("; ");
}

function postReview(
    bookingId: string,
    login: TestLogin,
    body: object,
) {
    return request(app)
        .post(`/api/v1/bookings/${bookingId}/review`)
        .set("Origin", env.APP_ORIGIN)
        .set("X-CSRF-Token", login.csrfToken)
        .set("Cookie", cookie(login))
        .send(body);
}

function reviewsPath() {
    return `/api/v1/listings/${listingId}/reviews`;
}

// ====================
// Booking fixture
// ====================

async function seedBooking(
    status: "PENDING" | "ACTIVE" | "COMPLETED",
    offset: number,
) {
    const date = day(offset);

    const scheduledStart = new Date(
        `${date}T00:00:00+05:30`
    );

    const clock = await readDatabaseClock(prisma);

    const createdAt = new Date(
        Math.min(
            clock.now.getTime() - 3_600_000,
            scheduledStart.getTime() - 3_600_000,
        )
    );

    const pendingExpiresAt = new Date(
        Math.min(
            createdAt.getTime() + 48 * 3_600_000,
            scheduledStart.getTime() + 24 * 3_600_000,
        )
    );

    const completed = status === "COMPLETED";
    const handedOver = status !== "PENDING";

    const actualReturnAt = completed
        ? new Date(scheduledStart.getTime() + 3_600_000)
        : null;

    const booking = await prisma.booking.create({
        data: {
            listingId,
            borrowerId,

            startDate: parseDateOnly(date),
            endDate: parseDateOnly(date),

            status,
            dailyPriceSnapshot: "35.50",

            createdAt,
            pendingExpiresAt,

            approvedAt: handedOver
                ? new Date(createdAt.getTime() + 60_000)
                : null,

            actualHandoverAt: handedOver
                ? scheduledStart
                : null,

            actualReturnAt,

            closedAt: actualReturnAt,

            borrowerContactEmail: completed
                ? null
                : "borrower@example.test",

            lenderContactEmail: status === "ACTIVE"
                ? "lender@example.test"
                : null,
        },
    });

    if (handedOver) {
        await prisma.calendarClaim.create({
            data: {
                listingId,
                bookingId: booking.id,
                claimDate: parseDateOnly(date),
                claimType: "RESERVATION",
            },
        });
    }

    return booking;
}

// ====================
// Setup
// ====================

beforeEach(async () => {
    userIds = [];
    listingId = "";

    const college = await prisma.college.findFirstOrThrow();

    const category = await prisma.category.findUniqueOrThrow({
        where: {
            slug: "calculators-instruments",
        },
    });

    collegeId = college.id;

    ownerId = await createUser();
    borrowerId = await createUser();
    unrelatedId = await createUser();

    listingTitle = `Calculator ${randomUUID()}`;

    const listing = await prisma.listing.create({
        data: {
            ownerId,
            collegeId,
            categoryId: category.id,

            title: listingTitle,
            description: "Functional calculator",
            condition: "GOOD",
            dailyPrice: "35.50",
            preferredPickupLocation: "College library",
            maxRentalDays: 7,
            status: "PUBLISHED",
        },
    });

    listingId = listing.id;

    await prisma.listingImage.create({
        data: {
            listingId,
            cloudinaryPublicId: randomUUID(),
            imageUrl: "https://example.test/calculator.webp",
            position: 1,
        },
    });

    const clock = await readDatabaseClock(prisma);

    today = clock.today;
});

// ====================
// Cleanup
// ====================

afterEach(async () => {
    if (listingId) {
        await prisma.review.deleteMany({
            where: {
                booking: { listingId },
            },
        });

        await prisma.notificationOutbox.deleteMany({
            where: {
                booking: { listingId },
            },
        });

        await prisma.calendarClaim.deleteMany({
            where: { listingId },
        });

        await prisma.booking.deleteMany({
            where: { listingId },
        });

        await prisma.listing.delete({
            where: { id: listingId },
        });
    }

    await prisma.authSession.deleteMany({
        where: {
            userId: { in: userIds },
        },
    });

    await prisma.user.deleteMany({
        where: {
            id: { in: userIds },
        },
    });
});

// ====================
// Review creation
// ====================

describe("Review creation", () => {

    it("enforces authentication, participant access and borrower role", async () => {
        const booking = await seedBooking("COMPLETED", -2);

        const unauthenticated = await request(app)
            .post(`/api/v1/bookings/${booking.id}/review`)
            .send({ rating: 5 });

        expect(unauthenticated.status).toBe(401);

        const lender = await loginFor(ownerId);

        const forbidden = await postReview(
            booking.id,
            lender,
            { rating: 5 }
        );

        expect(forbidden.status).toBe(403);
        expect(forbidden.body.error.code).toBe("FORBIDDEN");

        const unrelated = await loginFor(unrelatedId);

        const hidden = await postReview(
            booking.id,
            unrelated,
            { rating: 5 }
        );

        expect(hidden.status).toBe(404);

        expect(await prisma.review.count({
            where: { bookingId: booking.id },
        })).toBe(0);
    });

    it("requires completed onboarding, trusted origin and CSRF", async () => {
        const booking = await seedBooking("COMPLETED", -2);

        const borrower = await loginFor(borrowerId);

        const invalidCsrf = await postReview(
            booking.id,
            borrower,
            { rating: 5 }
        ).set("X-CSRF-Token", "invalid");

        expect(invalidCsrf.status).toBe(403);

        const invalidOrigin = await postReview(
            booking.id,
            borrower,
            { rating: 5 }
        ).set("Origin", "https://untrusted.example");

        expect(invalidOrigin.status).toBe(403);

        await prisma.user.update({
            where: { id: borrowerId },
            data: { collegeId: null },
        });

        const incomplete = await loginFor(borrowerId);

        const result = await postReview(
            booking.id,
            incomplete,
            { rating: 5 }
        );

        expect(result.status).toBe(403);
        expect(result.body.error.code)
            .toBe("ONBOARDING_REQUIRED");

        expect(await prisma.review.count({
            where: { bookingId: booking.id },
        })).toBe(0);
    });

    it("rejects invalid rating and comment inputs", async () => {
        const booking = await seedBooking("COMPLETED", -2);
        const borrower = await loginFor(borrowerId);

        const invalidBodies = [
            {},
            { rating: 0 },
            { rating: 6 },
            { rating: 4.5 },
            { rating: "5" },
            { rating: 5, comment: "x".repeat(1001) },
            { rating: 5, comment: "invalid\0comment" },
            { rating: 5, unexpected: true },
        ];

        for (const body of invalidBodies) {
            const response = await postReview(
                booking.id,
                borrower,
                body
            );

            expect(response.status).toBe(400);
        }

        expect(await prisma.review.count({
            where: { bookingId: booking.id },
        })).toBe(0);
    });

    it("rejects reviews before rental completion", async () => {
        const pending = await seedBooking("PENDING", 2);
        const active = await seedBooking("ACTIVE", -1);

        const borrower = await loginFor(borrowerId);

        for (const booking of [pending, active]) {
            const response = await postReview(
                booking.id,
                borrower,
                { rating: 5 }
            );

            expect(response.status).toBe(409);
            expect(response.body.error.code).toBe("INVALID_STATE");
        }

        expect(await prisma.review.count({
            where: {
                booking: { listingId },
            },
        })).toBe(0);
    });

    it("creates a review and updates booking review eligibility", async () => {
        const booking = await seedBooking("COMPLETED", -2);

        const borrower = await loginFor(borrowerId);
        const lender = await loginFor(ownerId);

        const bookingPath = `/api/v1/bookings/${booking.id}`;

        const before = await request(app)
            .get(bookingPath)
            .set("Cookie", cookie(borrower));

        expect(before.status).toBe(200);

        expect(before.body.data).toMatchObject({
            reviewed: false,
            allowedActions: ["REVIEW"],
        });

        // Archived listings remain reviewable.

        await prisma.listing.update({
            where: { id: listingId },
            data: { status: "ARCHIVED" },
        });

        const created = await postReview(
            booking.id,
            borrower,
            {
                rating: 5,
                comment: "  Excellent condition  ",
            }
        );

        expect(created.status).toBe(201);

        expect(created.body.data).toEqual({
            bookingId: booking.id,
            author: {
                id: borrowerId,
                name: "Review Test User",
                avatarUrl: null,
            },
            rating: 5,
            comment: "Excellent condition",
            createdAt: expect.any(String),
        });

        const stored = await prisma.review.findUniqueOrThrow({
            where: { bookingId: booking.id },
        });

        expect(stored).toMatchObject({
            rating: 5,
            comment: "Excellent condition",
        });

        const after = await request(app)
            .get(bookingPath)
            .set("Cookie", cookie(borrower));

        expect(after.status).toBe(200);

        expect(after.body.data).toMatchObject({
            reviewed: true,
            allowedActions: [],
        });

        const lenderDetail = await request(app)
            .get(bookingPath)
            .set("Cookie", cookie(lender));

        expect(lenderDetail.status).toBe(200);

        expect(lenderDetail.body.data).toMatchObject({
            reviewed: true,
            allowedActions: [],
        });

        const duplicate = await postReview(
            booking.id,
            borrower,
            { rating: 3 }
        );

        expect(duplicate.status).toBe(409);
        expect(duplicate.body.error.code)
            .toBe("DUPLICATE_REVIEW");
    });

    it("prevents concurrent duplicate reviews", async () => {
        const booking = await seedBooking("COMPLETED", -2);
        const borrower = await loginFor(borrowerId);

        const results = await Promise.all([
            postReview(
                booking.id,
                borrower,
                { rating: 4, comment: "   " }
            ),

            postReview(
                booking.id,
                borrower,
                { rating: 5 }
            ),
        ]);

        expect(
            results.map(result => result.status).sort()
        ).toEqual([201, 409]);

        const failed = results.find(
            result => result.status === 409
        );

        expect(failed?.body.error.code)
            .toBe("DUPLICATE_REVIEW");

        const reviews = await prisma.review.findMany({
            where: { bookingId: booking.id },
        });

        expect(reviews).toHaveLength(1);
        expect(reviews[0]?.comment).toBeNull();
    });
});

// ====================
// Listing reviews
// ====================

describe("Listing review retrieval and ratings", () => {

    it("returns a null average when reviews do not exist", async () => {
        const response = await request(app)
            .get(`/api/v1/listings/${listingId}`);

        expect(response.status).toBe(200);

        expect(response.body.data.rating).toEqual({
            average: null,
            count: 0,
        });
    });

    it("paginates reviews and aggregates ratings across all reviews", async () => {
        const first = await seedBooking("COMPLETED", -3);
        const second = await seedBooking("COMPLETED", -2);
        const third = await seedBooking("COMPLETED", -1);

        const timestamp = new Date();

        await prisma.review.createMany({
            data: [
                {
                    bookingId: first.id,
                    rating: 5,
                    createdAt: new Date(
                        timestamp.getTime() - 60_000
                    ),
                },
                {
                    bookingId: second.id,
                    rating: 4,
                    createdAt: timestamp,
                },
                {
                    bookingId: third.id,
                    rating: 4,
                    createdAt: timestamp,
                },
            ],
        });

        // Equal timestamps use bookingId DESC.

        const newestIds = [
            second.id,
            third.id,
        ].sort().reverse();

        const expectedIds = [
            ...newestIds,
            first.id,
        ];

        await getListingReviews(
            listingId,
            { page: 1, limit: 1 }
        );

        for (let page = 1; page <= 3; page++) {
            const result = await request(app)
                .get(`${reviewsPath()}?page=${page}&limit=1`);

            expect(result.status).toBe(200);
            expect(result.body.data).toHaveLength(1);

            expect(result.body.data[0].bookingId)
                .toBe(expectedIds[page - 1]);

            expect(result.body.meta).toEqual({
                page,
                limit: 1,
                hasNext: page < 3,
            });

            expect(result.body.data[0].author)
                .not.toHaveProperty("email");

            expect(result.body.data[0].author)
                .not.toHaveProperty("phone");
        }

        const empty = await request(app)
            .get(`${reviewsPath()}?page=4&limit=1`);

        expect(empty.status).toBe(200);
        expect(empty.body.data).toEqual([]);
        expect(empty.body.meta.hasNext).toBe(false);

        const expectedRating = {
            average: 4.3,
            count: 3,
        };

        // Listing detail.

        const detail = await request(app)
            .get(`/api/v1/listings/${listingId}`);

        expect(detail.status).toBe(200);
        expect(detail.body.data.rating).toEqual(expectedRating);

        // Marketplace listing cards.

        const marketplace = await request(app)
            .get("/api/v1/listings")
            .query({ q: listingTitle });

        expect(marketplace.status).toBe(200);

        expect(marketplace.body.data).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: listingId,
                    rating: expectedRating,
                }),
            ])
        );

        // Owner listing cards.

        const owner = await loginFor(ownerId);

        const myListings = await request(app)
            .get("/api/v1/users/me/listings")
            .set("Cookie", cookie(owner));

        expect(myListings.status).toBe(200);

        expect(myListings.body.data).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: listingId,
                    rating: expectedRating,
                }),
            ])
        );
    });

    it("protects reviews of paused and archived listings", async () => {
        const booking = await seedBooking("COMPLETED", -2);

        await prisma.review.create({
            data: {
                bookingId: booking.id,
                rating: 5,
            },
        });

        const owner = await loginFor(ownerId);
        const unrelated = await loginFor(unrelatedId);

        for (const status of ["PAUSED", "ARCHIVED"]) {
            await prisma.listing.update({
                where: { id: listingId },
                data: { status },
            });

            const guest = await request(app)
                .get(reviewsPath());

            expect(guest.status).toBe(404);

            const otherUser = await request(app)
                .get(reviewsPath())
                .set("Cookie", cookie(unrelated));

            expect(otherUser.status).toBe(404);

            const ownerResponse = await request(app)
                .get(reviewsPath())
                .set("Cookie", cookie(owner));

            expect(ownerResponse.status).toBe(200);
            expect(ownerResponse.body.data).toHaveLength(1);
        }
    });

    it("rejects invalid pagination parameters", async () => {
        const queries = [
            { page: "0" },
            { page: "1001" },
            { limit: "0" },
            { limit: "51" },
            { page: "1.5" },
            { unexpected: "true" },
        ];

        for (const query of queries) {
            const response = await request(app)
                .get(reviewsPath())
                .query(query);

            expect(response.status).toBe(400);
        }
    });
});