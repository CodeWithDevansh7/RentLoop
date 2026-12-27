import type { Prisma } from "../../generated/prisma/client.js";

import {
    bookingDetailSelect,
} from "./booking.mapper.js";

import type {
    SharedContact,
} from "./booking.types.js";

// ====================
// Listing read for booking
// ====================

export function findBookingListing(
    tx: Prisma.TransactionClient,
    listingId: string,
) {
    return tx.listing.findUnique({
        where: {
            id: listingId,
        },

        select: {
            id: true,
            ownerId: true,
            status: true,
            dailyPrice: true,
            maxRentalDays: true,
        },
    });
}

// ====================
// Borrower contact locking
// ====================

interface BookingActor {
    id: string;
    collegeId: string | null;
    email: string;
    phone: string | null;
}

export async function lockBookingActor(
    tx: Prisma.TransactionClient,
    userId: string,
): Promise<BookingActor | null> {
    const rows = await tx.$queryRaw<BookingActor[]>`
        SELECT
            id,
            college_id AS "collegeId",
            email,
            phone
        FROM users
        WHERE id = ${userId}::uuid
        FOR NO KEY UPDATE
    `;

    return rows[0] ?? null;
}

// ====================
// Duplicate pending request
// ====================

interface PendingOverlapInput {
    listingId: string;
    borrowerId: string;
    startDate: Date;
    endDate: Date;
    now: Date;
}

export async function hasOverlappingPendingRequest(
    tx: Prisma.TransactionClient,
    input: PendingOverlapInput,
): Promise<boolean> {
    const booking = await tx.booking.findFirst({
        where: {
            listingId: input.listingId,
            borrowerId: input.borrowerId,

            status: "PENDING",

            pendingExpiresAt: {
                gt: input.now,
            },

            startDate: {
                lte: input.endDate,
            },

            endDate: {
                gte: input.startDate,
            },
        },

        select: {
            id: true,
        },
    });

    return booking !== null;
}

// ====================
// Create pending booking
// ====================

interface CreatePendingBookingInput {
    listingId: string;
    borrowerId: string;

    startDate: Date;
    endDate: Date;

    dailyPriceSnapshot: Prisma.Decimal;

    pendingExpiresAt: Date;
    now: Date;

    contact: SharedContact;
}

export function createPendingBooking(
    tx: Prisma.TransactionClient,
    input: CreatePendingBookingInput,
) {
    return tx.booking.create({
        data: {
            listingId: input.listingId,
            borrowerId: input.borrowerId,

            startDate: input.startDate,
            endDate: input.endDate,

            dailyPriceSnapshot: input.dailyPriceSnapshot,

            status: "PENDING",

            createdAt: input.now,
            updatedAt: input.now,

            pendingExpiresAt: input.pendingExpiresAt,

            borrowerContactEmail: input.contact.email,
            borrowerContactPhone: input.contact.phone,
        },

        select: bookingDetailSelect,
    });
}

// ====================
// Transactional notification intent
// ====================

interface BookingNotificationInput {
    bookingId: string;
    recipientId: string;

    eventType:
        | "BOOKING_REQUESTED"
        | "BOOKING_CONFIRMED"
        | "BOOKING_REJECTED"
        | "BOOKING_CANCELLED";

    now: Date;
}

export async function insertBookingNotification(
    tx: Prisma.TransactionClient,
    input: BookingNotificationInput,
): Promise<void> {
    await tx.notificationOutbox.create({
        data: {
            bookingId: input.bookingId,
            recipientId: input.recipientId,
            eventType: input.eventType,

            availableAt: input.now,
            createdAt: input.now,
            updatedAt: input.now,
        },
    });
}