import type { Prisma } from "../../generated/prisma/client.js";

import prisma from "../../db/prisma.js";

import { AppError } from "../../utils/app-error.js";

import {
    parseDateOnly,
    inclusiveDays,
    formatDateOnly
} from "../../utils/calendar-date.js";

import {
    runListingTransaction,
    runListingRead,
    lockListing,
    readDatabaseClock,
    success,
    failure,
    unwrap,
    type ListingActionClock,
    type MutationOutcome,
} from "../listings/listing.transaction.js";

import {
    findListingOwnership,
    findEffectiveCalendarClaims,
    getListingPhysicalAvailability,
    
} from "../listings/listing.repository.js";

import {
    reconcileListingBookings,
} from "./booking.reconciliation.js";

import {
    findBookingListing,
    lockBookingActor,
    hasOverlappingPendingRequest,
    createPendingBooking,
    insertBookingNotification,
    findParticipantBookings,
    findParticipantBookingDetail,
} from "./booking.repository.js";

import {
    calculatePendingExpiry,
} from "./booking.utils.js";

import {
    mapBookingDetail,
    mapBookingSummary
} from "./booking.mapper.js";

import type {
    CreateBookingInput,
    BookingDetailDto,
    ContactMethod,
    SharedContact,
    BookingsQuery
} from "./booking.types.js";

import {
    getPageResult,
} from "../../utils/pagination.js";

// ====================
// Error helpers
// ====================

function listingNotFound(): AppError {
    return new AppError(
        404,
        "NOT_FOUND",
        "Listing not found"
    );
}

function selfRentalError(): AppError {
    return new AppError(
        403,
        "FORBIDDEN",
        "You cannot rent your own listing"
    );
}

// ====================
// Contact consent
// ====================

function captureSelectedContact(
    profile: {
        email: string;
        phone: string | null;
    },
    methods: readonly ContactMethod[],
): SharedContact | null {
    const email = methods.includes("EMAIL")
        ? profile.email
        : null;

    const phone = methods.includes("PHONE")
        ? profile.phone
        : null;

    if (
        (methods.includes("EMAIL") && !email) ||
        (methods.includes("PHONE") && !phone) ||
        (!email && !phone)
    ) {
        return null;
    }

    return { email, phone };
}

// ====================
// Availability check
// ====================

export async function isBookingRangeAvailable(
    tx: Prisma.TransactionClient,
    listingId: string,
    startDate: string,
    endDate: string,
    clock: ListingActionClock,
): Promise<boolean> {
    const claims = await findEffectiveCalendarClaims(
        tx,
        listingId,
        startDate,
        endDate,
        clock.today
    );

    if (claims.length > 0) {
        return false;
    }

    if (
        startDate <= clock.today &&
        endDate >= clock.today
    ) {
        const physical =
            await getListingPhysicalAvailability(
                tx,
                listingId,
                clock.today
            );

        if (physical.physicallyUnavailableToday) {
            return false;
        }
    }

    return true;
}

// ====================
// Create booking request
// ====================

export async function createBooking(
    borrowerId: string,
    input: CreateBookingInput,
): Promise<BookingDetailDto> {
    const {
        listingId,
        startDate,
        endDate,
        contactMethods,
    } = input;

    // Initial visibility check.
    // This is not authoritative for availability or price.

    const visibleListing = await findListingOwnership(
        prisma,
        listingId
    );

    if (!visibleListing) {
        throw listingNotFound();
    }

    if (visibleListing.ownerId === borrowerId) {
        throw selfRentalError();
    }

    if (visibleListing.status !== "PUBLISHED") {
        throw listingNotFound();
    }

    const outcome = await runListingTransaction<
        MutationOutcome<BookingDetailDto>
    >(async tx => {

        // 1. Acquire the stable listing row lock.

        if (!await lockListing(tx, listingId)) {
            return failure(listingNotFound());
        }

        // 2. Read authoritative listing data after locking.

        const listing = await findBookingListing(
            tx,
            listingId
        );

        if (!listing) {
            return failure(listingNotFound());
        }

        if (listing.ownerId === borrowerId) {
            return failure(selfRentalError());
        }

        // 3. Lock borrower contact values.

        const borrower = await lockBookingActor(
            tx,
            borrowerId
        );

        // 4. Read database time after acquiring locks.

        const clock = await readDatabaseClock(tx);

        // 5. Reconcile expired pending/no-show bookings.

        await reconcileListingBookings(
            tx,
            listingId,
            listing.ownerId,
            clock
        );

        // 6. Revalidate listing and borrower state.

        if (listing.status !== "PUBLISHED") {
            return failure(
                new AppError(
                    409,
                    "LISTING_UNAVAILABLE",
                    "Listing is no longer available"
                )
            );
        }

        if (!borrower) {
            return failure(
                new AppError(
                    401,
                    "INVALID_SESSION",
                    "User no longer exists"
                )
            );
        }

        if (!borrower.collegeId) {
            return failure(
                new AppError(
                    403,
                    "ONBOARDING_REQUIRED",
                    "Complete onboarding before booking"
                )
            );
        }

        // 7. Validate rental dates and duration.

        const durationDays = inclusiveDays(
            startDate,
            endDate
        );

        if (
            startDate < clock.today ||
            !Number.isInteger(durationDays) ||
            durationDays < 1 ||
            durationDays > 30
        ) {
            return failure(
                new AppError(
                    400,
                    "VALIDATION_ERROR",
                    "Invalid rental date range"
                )
            );
        }

        if (durationDays > listing.maxRentalDays) {
            return failure(
                new AppError(
                    400,
                    "VALIDATION_ERROR",
                    "Rental duration exceeds the listing maximum"
                )
            );
        }

        // 8. Capture explicitly consented contact values.

        const contact = captureSelectedContact(
            borrower,
            contactMethods
        );

        if (!contact) {
            return failure(
                new AppError(
                    409,
                    "CONTACT_UNAVAILABLE",
                    "Selected contact methods are unavailable"
                )
            );
        }

        // 9. Check scheduled and physical availability.

        const available = await isBookingRangeAvailable(
            tx,
            listingId,
            startDate,
            endDate,
            clock
        );

        if (!available) {
            return failure(
                new AppError(
                    409,
                    "BOOKING_CONFLICT",
                    "Some requested dates are unavailable"
                )
            );
        }

        // 10. Prevent duplicate overlapping pending requests.

        const start = parseDateOnly(startDate);
        const end = parseDateOnly(endDate);

        const duplicate =
            await hasOverlappingPendingRequest(
                tx,
                {
                    listingId,
                    borrowerId,
                    startDate: start,
                    endDate: end,
                    now: clock.now,
                }
            );

        if (duplicate) {
            return failure(
                new AppError(
                    409,
                    "DUPLICATE_PENDING_REQUEST",
                    "You already have an overlapping pending request"
                )
            );
        }

        // 11. Calculate deadline.

        const pendingExpiresAt = calculatePendingExpiry(
            clock.now,
            startDate
        );

        // 12. Insert pending booking with immutable quote.

        const booking = await createPendingBooking(
            tx,
            {
                listingId,
                borrowerId,

                startDate: start,
                endDate: end,

                dailyPriceSnapshot: listing.dailyPrice,

                pendingExpiresAt,
                now: clock.now,

                contact,
            }
        );

        // 13. Insert notification intent atomically.

        await insertBookingNotification(
            tx,
            {
                bookingId: booking.id,
                recipientId: listing.ownerId,
                eventType: "BOOKING_REQUESTED",
                now: clock.now,
            }
        );

        // 14. Build privacy-safe response.

        return success(
            mapBookingDetail(
                booking,
                borrowerId,
                clock,
                false
            )
        );
    });

    return unwrap(outcome);
}

// ====================
// Booking retrieval
// ====================

export function getBookings(
    userId: string,
    query: BookingsQuery,
) {
    return runListingRead(async tx => {
        const clock = await readDatabaseClock(tx);

        const rows = await findParticipantBookings(
            tx,
            userId,
            query,
            clock
        );

        const page = getPageResult(rows, query);

        return {
            data: page.data.map(
                booking => mapBookingSummary(
                    booking,
                    userId,
                    clock
                )
            ),

            meta: page.meta,
        };
    });
}

// ====================
// Booking detail
// ====================

export function getBookingDetail(
    userId: string,
    bookingId: string,
) {
    return runListingRead(async tx => {
        const clock = await readDatabaseClock(tx);

        const booking = await findParticipantBookingDetail(
            tx,
            userId,
            bookingId
        );

        if (!booking) {
            throw new AppError(
                404,
                "NOT_FOUND",
                "Booking not found"
            );
        }

        const startDate = formatDateOnly(booking.startDate);
        const endDate = formatDateOnly(booking.endDate);

        const canConsiderApproval =
            booking.listing.owner.id === userId &&
            booking.status === "PENDING" &&
            booking.pendingExpiresAt > clock.now &&
            booking.listing.status === "PUBLISHED" &&
            startDate >= clock.today;

        const approvalAvailable =
            canConsiderApproval &&
            await isBookingRangeAvailable(
                tx,
                booking.listing.id,
                startDate,
                endDate,
                clock
            );

        return mapBookingDetail(
            booking,
            userId,
            clock,
            approvalAvailable
        );
    });
}