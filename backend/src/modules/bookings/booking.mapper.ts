import type { Prisma } from "../../generated/prisma/client.js";

import type {
    BookingSummaryDto,
    BookingDetailDto,
} from "./booking.types.js";

import type {
    ListingActionClock,
} from "../listings/listing.transaction.js";

import {
    bookingStatusSchema,
    bookingClosedReasonSchema,
} from "./booking.validators.js";

import {
    listingStatusSchema,
} from "../listings/listing.validators.js";

import {
    formatDateOnly,
    inclusiveDays,
} from "../../utils/calendar-date.js";

import {
    getBookingRole,
    getEffectiveBookingState,
    getOtherPartyContact,
    getAllowedBookingActions,
} from "./booking.utils.js";

// ====================
// Public user projection
// ====================

const publicUserSelect = {
    id: true,
    name: true,
    avatarUrl: true,
} satisfies Prisma.UserSelect;

// ====================
// Booking summary projection
// ====================

export const bookingSummarySelect = {
    id: true,

    listing: {
        select: {
            id: true,
            title: true,
            status: true,
            preferredPickupLocation: true,

            owner: {
                select: publicUserSelect,
            },

            images: {
                orderBy: {
                    position: "asc",
                },
                take: 1,
                select: {
                    id: true,
                    imageUrl: true,
                    position: true,
                },
            },
        },
    },

    borrower: {
        select: publicUserSelect,
    },

    startDate: true,
    endDate: true,

    dailyPriceSnapshot: true,
    totalPrice: true,

    status: true,
    createdAt: true,
    pendingExpiresAt: true,

    approvedAt: true,
    actualHandoverAt: true,
    actualReturnAt: true,

    closedAt: true,
    closedReason: true,
    reasonDetail: true,
    cancelledById: true,
} satisfies Prisma.BookingSelect;

// ====================
// Booking detail projection
// ====================

export const bookingDetailSelect = {
    ...bookingSummarySelect,

    borrowerContactEmail: true,
    borrowerContactPhone: true,

    lenderContactEmail: true,
    lenderContactPhone: true,

    review: {
        select: {
            bookingId: true,
        },
    },
} satisfies Prisma.BookingSelect;

// ====================
// Inferred database types
// ====================

export type BookingSummaryRow = Prisma.BookingGetPayload<{
    select: typeof bookingSummarySelect;
}>;

export type BookingDetailRow = Prisma.BookingGetPayload<{
    select: typeof bookingDetailSelect;
}>;

// ====================
// Summary mapper
// ====================

export function mapBookingSummary(
    booking: BookingSummaryRow,
    userId: string,
    clock: ListingActionClock,
): BookingSummaryDto {
    const myRole = getBookingRole(
        userId,
        booking.listing.owner.id,
        booking.borrower.id
    );

    const effectiveState = getEffectiveBookingState(
        {
            status: bookingStatusSchema.parse(
                booking.status
            ),

            endDate: booking.endDate,
            pendingExpiresAt: booking.pendingExpiresAt,
            closedAt: booking.closedAt,

            closedReason: bookingClosedReasonSchema
                .nullable()
                .parse(booking.closedReason),
        },
        clock
    );

    const startDate = formatDateOnly(booking.startDate);
    const endDate = formatDateOnly(booking.endDate);

    const durationDays = inclusiveDays(startDate, endDate);

    const coverImage = booking.listing.images[0];

    if (booking.totalPrice === null) {
        throw new Error(
            "Booking generated total price is missing"
        );
    }

    return {
        id: booking.id,

        listing: {
            id: booking.listing.id,
            title: booking.listing.title,

            status: listingStatusSchema.parse(
                booking.listing.status
            ),

            preferredPickupLocation:
                booking.listing.preferredPickupLocation,

            coverImage: coverImage
                ? {
                    id: coverImage.id,
                    url: coverImage.imageUrl,
                    position: coverImage.position,
                }
                : null,
        },

        lender: booking.listing.owner,
        borrower: booking.borrower,

        myRole,

        startDate,
        endDate,
        durationDays,

        dailyPrice: booking.dailyPriceSnapshot.toFixed(2),
        totalPrice: booking.totalPrice.toFixed(2),
        currency: "INR",

        status: effectiveState.status,
        overdue: effectiveState.overdue,

        createdAt: booking.createdAt.toISOString(),

        pendingExpiresAt:
            booking.pendingExpiresAt.toISOString(),

        noShowExpiresAt:
            effectiveState.noShowExpiresAt.toISOString(),

        approvedAt:
            booking.approvedAt?.toISOString() ?? null,

        actualHandoverAt:
            booking.actualHandoverAt?.toISOString() ?? null,

        actualReturnAt:
            booking.actualReturnAt?.toISOString() ?? null,

        closedAt:
            effectiveState.closedAt?.toISOString() ?? null,

        closedReason: effectiveState.closedReason,

        reasonDetail: booking.reasonDetail,
        cancelledBy: booking.cancelledById,
    };
}

// ====================
// Detail mapper
// ====================

export function mapBookingDetail(
    booking: BookingDetailRow,
    userId: string,
    clock: ListingActionClock,
    approvalAvailable: boolean,
    handoverAvailable = false,
): BookingDetailDto {
    const summary = mapBookingSummary(
        booking,
        userId,
        clock
    );

    const reviewed = booking.review !== null;

    return {
        ...summary,

        otherPartyContact: getOtherPartyContact(
            booking,
            summary.myRole,
            summary.status
        ),

        allowedActions: getAllowedBookingActions(
            summary.status,
            summary.myRole,

            approvalAvailable &&
            summary.listing.status === "PUBLISHED" &&
            summary.startDate >= clock.today,

            handoverAvailable &&
            summary.startDate <= clock.today &&
            summary.endDate >= clock.today,

            reviewed
        ),

        reviewed,
    };
}