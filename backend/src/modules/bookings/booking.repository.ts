import type { Prisma } from "../../generated/prisma/client.js";

import {
    bookingDetailSelect,
    bookingSummarySelect
} from "./booking.mapper.js";

import type {
    SharedContact,
    BookingsQuery,
    BookingRoleFilter,
    VerificationOperation,
} from "./booking.types.js";

import {
    getPaginationArgs,
} from "../../utils/pagination.js";

import {
    parseDateOnly,
} from "../../utils/calendar-date.js";

import type {
    ListingActionClock,
} from "../listings/listing.transaction.js";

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

// ====================
// Participant filter
// ====================

function participantFilter(
    userId: string,
    role: BookingRoleFilter = "all",
): Prisma.BookingWhereInput {
    const borrower = {
        borrowerId: userId,
    };

    const lender = {
        listing: {
            ownerId: userId,
        },
    };

    if (role === "borrower") return borrower;
    if (role === "lender") return lender;

    return {
        OR: [borrower, lender],
    };
}

// ====================
// Booking list
// ====================

export function findParticipantBookings(
    tx: Prisma.TransactionClient,
    userId: string,
    query: BookingsQuery,
    clock: ListingActionClock,
) {
    const today = parseDateOnly(clock.today);

    const filters: Prisma.BookingWhereInput[] = [
        participantFilter(userId, query.role),
    ];

    const expired: Prisma.BookingWhereInput = {
        OR: [
            {
                status: "EXPIRED",
            },
            {
                status: "PENDING",
                pendingExpiresAt: {
                    lte: clock.now,
                },
            },
            {
                status: "CONFIRMED",
                endDate: {
                    lt: today,
                },
            },
        ],
    };

    if (query.status === "EXPIRED") {
        filters.push(expired);
    } else if (query.status === "PENDING") {
        filters.push({
            status: "PENDING",
            pendingExpiresAt: {
                gt: clock.now,
            },
        });
    } else if (query.status === "CONFIRMED") {
        filters.push({
            status: "CONFIRMED",
            endDate: {
                gte: today,
            },
        });
    } else if (query.status) {
        filters.push({
            status: query.status,
        });
    }

    if (query.overdue === true) {
        filters.push({
            status: "ACTIVE",
            endDate: {
                lt: today,
            },
        });
    }

    if (query.history === true) {
        filters.push({
            OR: [
                {
                    status: {
                        in: [
                            "COMPLETED",
                            "CANCELLED",
                            "REJECTED",
                        ],
                    },
                },
                expired,
            ],
        });
    }

    return tx.booking.findMany({
        where: {
            AND: filters,
        },

        orderBy: [
            { createdAt: "desc" },
            { id: "desc" },
        ],

        ...getPaginationArgs(query),

        select: bookingSummarySelect,
    });
}

// ====================
// Booking detail
// ====================

export function findParticipantBookingDetail(
    tx: Prisma.TransactionClient,
    userId: string,
    bookingId: string,
) {
    return tx.booking.findFirst({
        where: {
            id: bookingId,
            ...participantFilter(userId),
        },

        select: bookingDetailSelect,
    });
}

// ====================
// Mutation preflight
// ====================

export function findParticipantBookingIdentity(
    tx: Prisma.TransactionClient,
    userId: string,
    bookingId: string,
) {
    return tx.booking.findFirst({
        where: {
            id: bookingId,
            ...participantFilter(userId),
        },

        select: {
            listingId: true,
            borrowerId: true,

            listing: {
                select: {
                    ownerId: true,
                },
            },
        },
    });
}

// ====================
// Reserve all booking dates
// ====================

export function insertReservationClaims(
    tx: Prisma.TransactionClient,
    listingId: string,
    bookingId: string,
    startDate: string,
    endDate: string,
    now: Date,
) {
    return tx.$executeRaw`
        INSERT INTO calendar_claims (
            listing_id,
            booking_id,
            claim_date,
            claim_type,
            created_at
        )

        SELECT
            ${listingId}::uuid,
            ${bookingId}::uuid,
            ${startDate}::date + day_offset,
            'RESERVATION',
            ${now}::timestamptz

        FROM generate_series(
            0,
            ${endDate}::date - ${startDate}::date
        ) AS days(day_offset)
    `;
}

// ====================
// Confirm pending booking
// ====================

export function confirmPendingBooking(
    tx: Prisma.TransactionClient,
    bookingId: string,
    contact: SharedContact,
    now: Date,
) {
    return tx.booking.updateMany({
        where: {
            id: bookingId,
            status: "PENDING",
        },

        data: {
            status: "CONFIRMED",

            approvedAt: now,
            updatedAt: now,

            lenderContactEmail: contact.email,
            lenderContactPhone: contact.phone,
        },
    });
}

// ====================
// Close a booking
// ====================

interface CloseBookingRecordInput {
    bookingId: string;
    expectedStatus: "PENDING" | "CONFIRMED";

    action: "reject" | "cancel";
    actorId: string;

    reason?: string | undefined;

    now: Date;
}

export function closeBookingRecord(
    tx: Prisma.TransactionClient,
    input: CloseBookingRecordInput,
) {
    return tx.booking.updateMany({
        where: {
            id: input.bookingId,
            status: input.expectedStatus,
        },

        data: {
            status: input.action === "reject"
                ? "REJECTED"
                : "CANCELLED",

            closedReason: input.action === "reject"
                ? "MANUAL_REJECTION"
                : "CANCELLED",

            reasonDetail: input.reason ?? null,

            cancelledById: input.action === "cancel"
                ? input.actorId
                : null,

            closedAt: input.now,
            updatedAt: input.now,

            borrowerContactEmail: null,
            borrowerContactPhone: null,
            lenderContactEmail: null,
            lenderContactPhone: null,
        },
    });
}

// ====================
// Release reservations
// ====================

export function releaseBookingReservations(
    tx: Prisma.TransactionClient,
    listingId: string,
    bookingId: string,
) {
    return tx.calendarClaim.deleteMany({
        where: {
            listingId,
            bookingId,
            claimType: "RESERVATION",
        },
    });
}


// ====================
// Verification challenges
// ====================

export function findVerificationChallenge(
    tx: Prisma.TransactionClient,
    bookingId: string,
    operation: VerificationOperation,
) {
    return tx.verificationCode.findUnique({
        where: {
            bookingId_operation: {
                bookingId,
                operation,
            },
        },
    });
}

interface SaveVerificationChallengeInput {
    bookingId: string;
    operation: VerificationOperation;
    generation: number;

    verifierHmac: Uint8Array<ArrayBuffer>;

    generatedAt: Date;
    expiresAt: Date;

    budgetWindowStartedAt: Date;
    budgetFailedAttempts: number;
}

export function saveVerificationChallenge(
    tx: Prisma.TransactionClient,
    input: SaveVerificationChallengeInput,
) {
    const {
        bookingId,
        operation,
        ...challenge
    } = input;

    const data = {
        ...challenge,
        consumedAt: null,
        failedAttempts: 0,
    };

    return tx.verificationCode.upsert({
        where: {
            bookingId_operation: {
                bookingId,
                operation,
            },
        },

        create: {
            bookingId,
            operation,
            ...data,
        },

        update: data,
    });
}

type VerificationChallengeUpdate = Pick<
    Prisma.VerificationCodeUpdateManyMutationInput,
    | "failedAttempts"
    | "budgetFailedAttempts"
    | "budgetWindowStartedAt"
    | "consumedAt"
>;

export async function updateVerificationChallenge(
    tx: Prisma.TransactionClient,
    bookingId: string,
    operation: VerificationOperation,
    generation: number,
    data: VerificationChallengeUpdate,
): Promise<void> {
    const result = await tx.verificationCode.updateMany({
        where: {
            bookingId,
            operation,
            generation,
            consumedAt: null,
        },

        data,
    });

    if (result.count !== 1) {
        throw new Error(
            "Verification challenge update count mismatch"
        );
    }
}


// ====================
// Rental lifecycle
// ====================

export async function lockBookingForLifecycle(
    tx: Prisma.TransactionClient,
    listingId: string,
    bookingId: string,
): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id
        FROM bookings
        WHERE id = ${bookingId}::uuid
            AND listing_id = ${listingId}::uuid
        FOR UPDATE
    `;

    return rows.length === 1;
}

export function activateConfirmedBooking(
    tx: Prisma.TransactionClient,
    bookingId: string,
    now: Date,
) {
    return tx.booking.updateMany({
        where: {
            id: bookingId,
            status: "CONFIRMED",
        },

        data: {
            status: "ACTIVE",
            actualHandoverAt: now,
            updatedAt: now,
        },
    });
}


// ====================
// Complete active rental
// ====================

export function completeActiveBooking(
    tx: Prisma.TransactionClient,
    bookingId: string,
    now: Date,
) {
    return tx.booking.updateMany({
        where: {
            id: bookingId,
            status: "ACTIVE",
        },

        data: {
            status: "COMPLETED",

            actualReturnAt: now,
            closedAt: now,
            updatedAt: now,

            borrowerContactEmail: null,
            borrowerContactPhone: null,
            lenderContactEmail: null,
            lenderContactPhone: null,
        },
    });
}

// ====================
// Release future reservation claims
// ====================

export function releaseReservationsAfterReturn(
    tx: Prisma.TransactionClient,
    listingId: string,
    bookingId: string,
    returnDate: string,
) {
    return tx.$executeRaw`
        DELETE FROM calendar_claims
        WHERE listing_id = ${listingId}::uuid
            AND booking_id = ${bookingId}::uuid
            AND claim_type = 'RESERVATION'
            AND claim_date > ${returnDate}::date
    `;
}


export function findExpiryListingCandidates(
    db: Prisma.TransactionClient,
    limitPerType = 25,
) {
    return db.$queryRaw<
        { listingId: string }[]
    >`
        WITH pending AS (
            SELECT listing_id

            FROM bookings

            WHERE status = 'PENDING'
                AND pending_expires_at <= statement_timestamp()

            ORDER BY pending_expires_at, id

            LIMIT ${limitPerType}::integer
        ),
        no_show AS (
            SELECT listing_id

            FROM bookings

            WHERE status = 'CONFIRMED'
                AND end_date < (
                    statement_timestamp()
                    AT TIME ZONE 'Asia/Kolkata'
                )::date

            ORDER BY end_date, id

            LIMIT ${limitPerType}::integer
        )

        SELECT listing_id AS "listingId"
        FROM pending

        UNION

        SELECT listing_id AS "listingId"
        FROM no_show
    `;
}


export function findReturnReminderCandidates(
    db: Prisma.TransactionClient,
    limit = 50,
) {
    return db.$queryRaw<
        {
            bookingId: string;
            listingId: string;
        }[]
    >`
        SELECT
            b.id AS "bookingId",
            b.listing_id AS "listingId"

        FROM bookings b

        WHERE b.status = 'ACTIVE'

            AND b.end_date <= (
                statement_timestamp()
                AT TIME ZONE 'Asia/Kolkata'
            )::date

            AND NOT EXISTS (
                SELECT 1
                FROM notification_outbox n

                WHERE n.booking_id = b.id
                    AND n.recipient_id = b.borrower_id

                    AND n.event_type = CASE

                        WHEN b.end_date = (
                            statement_timestamp()
                            AT TIME ZONE 'Asia/Kolkata'
                        )::date

                        THEN 'RETURN_DUE'

                        ELSE 'RETURN_OVERDUE'
                    END
            )

        ORDER BY b.end_date, b.id

        LIMIT ${limit}::integer
    `;
}