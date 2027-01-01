import request from "supertest";
import { randomUUID } from "node:crypto";

import {
    describe,
    expect,
    it,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

import prisma from "../../../src/db/prisma.js";
import app from "../../../src/app.js";

import {
    createLoginSession,
} from "../../../src/modules/auth/auth.service.js";

import {
    authCookieService,
} from "../../../src/modules/auth/auth.dependencies.js";

import * as listingTransaction
    from "../../../src/modules/listings/listing.transaction.js";

import {
    parseDateOnly,
    formatDateOnly,
} from "../../../src/utils/calendar-date.js";

import type {
    DashboardSummary,
    BookingCounts,
} from "../../../src/modules/dashboard/dashboard.types.js";

const PATH = "/api/v1/dashboard";

let ownerId: string;
let borrowerId: string;
let otherOwnerId: string;
let otherBorrowerId: string;

let collegeId: string;
let categoryId: number;

let userIds: string[];
let listingIds: string[];

let clock: listingTransaction.ListingActionClock;

// ====================
// Helpers
// ====================

function emptyCounts(): BookingCounts {
    return {
        pending: 0,
        confirmed: 0,
        active: 0,
        overdue: 0,
        completed: 0,
        cancelled: 0,
        rejected: 0,
        expired: 0,
        history: 0,
    };
}

function day(offset: number): string {
    const date = parseDateOnly(clock.today);

    date.setUTCDate(date.getUTCDate() + offset);

    return formatDateOnly(date);
}

async function createUser(onboarded = true) {
    const unique = randomUUID();

    const user = await prisma.user.create({
        data: {
            googleSub: unique,
            email: `${unique}@example.test`,
            name: "Dashboard Test User",
            collegeId: onboarded ? collegeId : null,
        },
    });

    userIds.push(user.id);

    return user.id;
}

async function createListing(
    ownerId: string,
    status: "PUBLISHED" | "PAUSED" | "ARCHIVED" = "PUBLISHED",
) {
    const listing = await prisma.listing.create({
        data: {
            ownerId,
            collegeId,
            categoryId,
            title: "Dashboard Test Listing",
            description: "Functional calculator",
            condition: "GOOD",
            dailyPrice: "35.50",
            preferredPickupLocation: "College library",
            maxRentalDays: 7,
            status,
        },
    });

    listingIds.push(listing.id);

    await prisma.listingImage.create({
        data: {
            listingId: listing.id,
            cloudinaryPublicId: randomUUID(),
            imageUrl: "https://example.test/calculator.webp",
            position: 1,
        },
    });

    return listing.id;
}

async function loginCookie(userId: string) {
    const user = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
            googleSub: true,
            email: true,
            name: true,
            avatarUrl: true,
        },
    });

    const login = await createLoginSession(user);
    const names = authCookieService.names;

    return [
        `${names.access}=${login.accessToken}`,
        `${names.csrf}=${login.csrfToken}`,
    ].join("; ");
}

async function getDashboard(userId: string) {
    return request(app)
        .get(PATH)
        .set("Cookie", await loginCookie(userId));
}

// ====================
// Booking fixtures
// ====================

type FixtureStatus =
    | "PENDING"
    | "CONFIRMED"
    | "ACTIVE"
    | "COMPLETED"
    | "CANCELLED"
    | "REJECTED"
    | "EXPIRED";

async function seedBooking(
    listingId: string,
    borrowerId: string,
    status: FixtureStatus,
    offset: number,
) {
    const date = day(offset);

    const scheduledStart = new Date(
        `${date}T00:00:00+05:30`
    );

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

    const approved =
        status === "CONFIRMED" ||
        status === "ACTIVE" ||
        status === "COMPLETED";

    const handedOver =
        status === "ACTIVE" ||
        status === "COMPLETED";

    const terminal =
        status === "COMPLETED" ||
        status === "CANCELLED" ||
        status === "REJECTED" ||
        status === "EXPIRED";

    const actualReturnAt =
        status === "COMPLETED"
            ? new Date(scheduledStart.getTime() + 3_600_000)
            : null;

    const closedReason =
        status === "REJECTED"
            ? "MANUAL_REJECTION"
            : status === "CANCELLED"
                ? "CANCELLED"
                : status === "EXPIRED"
                    ? "PENDING_EXPIRED"
                    : null;

    const closedAt =
        status === "COMPLETED"
            ? actualReturnAt
            : status === "EXPIRED"
                ? pendingExpiresAt
                : terminal
                    ? new Date(createdAt.getTime() + 120_000)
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

            approvedAt: approved
                ? new Date(createdAt.getTime() + 60_000)
                : null,

            actualHandoverAt: handedOver
                ? scheduledStart
                : null,

            actualReturnAt,
            closedAt,
            closedReason,

            cancelledById:
                status === "CANCELLED"
                    ? borrowerId
                    : null,

            borrowerContactEmail: terminal
                ? null
                : "borrower@example.test",

            lenderContactEmail:
                status === "CONFIRMED" || status === "ACTIVE"
                    ? "lender@example.test"
                    : null,
        },
    });

    if (approved) {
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
// Setup and cleanup
// ====================

beforeEach(async () => {
    userIds = [];
    listingIds = [];

    const college = await prisma.college.findFirstOrThrow({
        select: { id: true },
    });

    const category = await prisma.category.findUniqueOrThrow({
        where: {
            slug: "calculators-instruments",
        },
        select: { id: true },
    });

    collegeId = college.id;
    categoryId = category.id;

    ownerId = await createUser();
    borrowerId = await createUser();
    otherOwnerId = await createUser();
    otherBorrowerId = await createUser();

    clock = await listingTransaction.readDatabaseClock(prisma);

    // Keep IST boundary tests deterministic.
    vi.spyOn(
        listingTransaction,
        "readDatabaseClock"
    ).mockResolvedValue(clock);
});

afterEach(async () => {
    vi.restoreAllMocks();

    await prisma.notificationOutbox.deleteMany({
        where: {
            booking: {
                listingId: { in: listingIds },
            },
        },
    });

    await prisma.calendarClaim.deleteMany({
        where: {
            listingId: { in: listingIds },
        },
    });

    await prisma.booking.deleteMany({
        where: {
            listingId: { in: listingIds },
        },
    });

    await prisma.listing.deleteMany({
        where: {
            id: { in: listingIds },
        },
    });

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
// Dashboard security
// ====================

describe("Dashboard security", () => {
    it("requires authentication", async () => {
        const response = await request(app).get(PATH);

        expect(response.status).toBe(401);
        expect(response.body.error.code)
            .toBe("AUTH_REQUIRED");
    });

    it("requires completed onboarding", async () => {
        const userId = await createUser(false);

        const response = await getDashboard(userId);

        expect(response.status).toBe(403);
        expect(response.body.error.code)
            .toBe("ONBOARDING_REQUIRED");
    });

    it("rejects unexpected query parameters and body", async () => {
        const cookie = await loginCookie(ownerId);

        const query = await request(app)
            .get(`${PATH}?unexpected=true`)
            .set("Cookie", cookie);

        expect(query.status).toBe(400);

        const body = await request(app)
            .get(PATH)
            .set("Cookie", cookie)
            .send({ unexpected: true });

        expect(body.status).toBe(400);
    });
});

// ====================
// Dashboard aggregation
// ====================

describe("Dashboard summary", () => {
    it("returns zero counts for a new user", async () => {
        const response = await getDashboard(ownerId);

        expect(response.status).toBe(200);

        expect(response.headers["cache-control"])
            .toBe("no-store");

        expect(response.body).toEqual({
            success: true,
            data: {
                listingCounts: {
                    published: 0,
                    paused: 0,
                    archived: 0,
                },
                incoming: emptyCounts(),
                outgoing: emptyCounts(),
                asOf: clock.now.toISOString(),
            },
        });
    });

    it("counts listings and bookings by effective status and role", async () => {
        const published = await createListing(ownerId);
        const paused = await createListing(ownerId, "PAUSED");
        const archived = await createListing(ownerId, "ARCHIVED");

        const unrelated = await createListing(otherOwnerId);

        // Live pending.
        await seedBooking(
            published, borrowerId, "PENDING", 2
        );

        // Confirmed ending today.
        await seedBooking(
            published, borrowerId, "CONFIRMED", 0
        );

        // Overdue active.
        await seedBooking(
            published, borrowerId, "ACTIVE", -1
        );

        // Active ending today: not overdue.
        await seedBooking(
            paused, borrowerId, "ACTIVE", 0
        );

        // Stored pending, logically expired.
        await seedBooking(
            published, borrowerId, "PENDING", -2
        );

        // Stored confirmed, logically expired no-show.
        await seedBooking(
            published, borrowerId, "CONFIRMED", -3
        );

        // Already reconciled expiry.
        await seedBooking(
            published, borrowerId, "EXPIRED", -4
        );

        // History on archived listing.
        await seedBooking(
            archived, borrowerId, "COMPLETED", -5
        );

        await seedBooking(
            published, borrowerId, "REJECTED", 3
        );

        await seedBooking(
            published, borrowerId, "CANCELLED", 4
        );

        // Current user also acts as a borrower.
        await seedBooking(
            unrelated, ownerId, "PENDING", 1
        );

        // Unrelated booking must be excluded.
        await seedBooking(
            unrelated, otherBorrowerId, "PENDING", 2
        );

        const response = await getDashboard(ownerId);

        expect(response.status).toBe(200);

        const data: DashboardSummary = response.body.data;

        expect(data.listingCounts).toEqual({
            published: 1,
            paused: 1,
            archived: 1,
        });

        expect(data.incoming).toEqual({
            pending: 1,
            confirmed: 1,
            active: 2,
            overdue: 1,
            completed: 1,
            cancelled: 1,
            rejected: 1,
            expired: 3,
            history: 6,
        });

        expect(data.outgoing).toEqual({
            ...emptyCounts(),
            pending: 1,
        });

        // Verify the same bookings from the borrower's role.
        const borrowerResponse = await getDashboard(borrowerId);

        expect(borrowerResponse.status).toBe(200);

        expect(borrowerResponse.body.data.incoming)
            .toEqual(emptyCounts());

        expect(borrowerResponse.body.data.outgoing)
            .toEqual(data.incoming);

        for (const counts of [data.incoming, data.outgoing]) {
            expect(counts.history).toBe(
                counts.completed +
                counts.cancelled +
                counts.rejected +
                counts.expired
            );

            expect(counts.overdue)
                .toBeLessThanOrEqual(counts.active);
        }
    });

    it("calculates expiry without modifying bookings, claims or outbox", async () => {
        const listingId = await createListing(ownerId);

        const pending = await seedBooking(
            listingId, borrowerId, "PENDING", -2
        );

        const confirmed = await seedBooking(
            listingId, borrowerId, "CONFIRMED", -1
        );

        await prisma.notificationOutbox.create({
            data: {
                bookingId: pending.id,
                recipientId: ownerId,
                eventType: "BOOKING_REQUESTED",
            },
        });

        async function readState() {
            const bookings = await prisma.booking.findMany({
                where: { listingId },
                orderBy: { id: "asc" },
            });

            const claims = await prisma.calendarClaim.findMany({
                where: { listingId },
                orderBy: { claimDate: "asc" },
            });

            const notifications =
                await prisma.notificationOutbox.findMany({
                    where: {
                        booking: { listingId },
                    },
                    orderBy: { id: "asc" },
                });

            return { bookings, claims, notifications };
        }

        const before = await readState();

        const response = await getDashboard(ownerId);

        expect(response.status).toBe(200);

        expect(response.body.data.incoming).toEqual({
            ...emptyCounts(),
            expired: 2,
            history: 2,
        });

        const after = await readState();

        expect(after).toEqual(before);

        expect(after.bookings.find(
            booking => booking.id === pending.id
        )?.status).toBe("PENDING");

        expect(after.bookings.find(
            booking => booking.id === confirmed.id
        )?.status).toBe("CONFIRMED");

        expect(after.claims).toHaveLength(1);
        expect(after.notifications).toHaveLength(1);
    });

    it("counts a pending booking as expired exactly at its deadline", async () => {
        const listingId = await createListing(ownerId);

        const booking = await seedBooking(
            listingId, borrowerId, "PENDING", 1
        );

        await prisma.booking.update({
            where: { id: booking.id },
            data: {
                pendingExpiresAt: clock.now,
            },
        });

        const response = await getDashboard(ownerId);

        expect(response.status).toBe(200);

        expect(response.body.data.incoming).toEqual({
            ...emptyCounts(),
            expired: 1,
            history: 1,
        });
    });
});