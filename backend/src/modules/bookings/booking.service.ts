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
    rejectListingPendingBookings
} from "./booking.reconciliation.js";

import {
    findBookingListing,
    lockBookingActor,
    hasOverlappingPendingRequest,
    createPendingBooking,
    insertBookingNotification,
    findParticipantBookings,
    findParticipantBookingDetail,
    findParticipantBookingIdentity,
    insertReservationClaims,
    confirmPendingBooking,
    closeBookingRecord,
    releaseBookingReservations,
} from "./booking.repository.js";

import {
    calculatePendingExpiry,
    getBookingRole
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
    BookingsQuery,
    ApproveBookingInput,
    RejectBookingInput,
    CancelBookingInput,
} from "./booking.types.js";

import {
    getPageResult,
} from "../../utils/pagination.js";

import {
    isNamedUniqueConstraintError,
} from "../../utils/database-error.js";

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

// ====================
// Approve booking
// ====================

export async function approveBooking(
    lenderId: string,
    bookingId: string,
    input: ApproveBookingInput,
): Promise<BookingDetailDto> {

    // Initial participant authorization.

    const identity =
        await findParticipantBookingIdentity(
            prisma,
            lenderId,
            bookingId
        );

    if (!identity) {
        throw new AppError(
            404,
            "NOT_FOUND",
            "Booking not found"
        );
    }

    if (identity.listing.ownerId !== lenderId) {
        throw new AppError(
            403,
            "FORBIDDEN",
            "Only the lender can approve this booking"
        );
    }

    const { listingId } = identity;

    const outcome = await runListingTransaction<
        MutationOutcome<BookingDetailDto>
    >(async tx => {

        // 1. Listing lock always comes first.

        if (!await lockListing(tx, listingId)) {
            return failure(listingNotFound());
        }

        const initialBooking =
            await findParticipantBookingDetail(
                tx,
                lenderId,
                bookingId
            );

        if (!initialBooking) {
            return failure(
                new AppError(
                    404,
                    "NOT_FOUND",
                    "Booking not found"
                )
            );
        }

        if (initialBooking.listing.owner.id !== lenderId) {
            return failure(
                new AppError(
                    403,
                    "FORBIDDEN",
                    "Only the lender can approve this booking"
                )
            );
        }

        // 2. Lock both participant profiles in consistent order.
        // Already confirmed retries do not recapture contacts.

        const actors: Awaited<
            ReturnType<typeof lockBookingActor>
        >[] = [];

        if (initialBooking.status === "PENDING") {
            const ids = [
                lenderId,
                initialBooking.borrower.id,
            ].sort();

            for (const id of ids) {
                actors.push(
                    await lockBookingActor(tx, id)
                );
            }
        }

        // 3. Read fresh time after acquiring locks.

        const clock = await readDatabaseClock(tx);

        await reconcileListingBookings(
            tx,
            listingId,
            lenderId,
            clock
        );

        // 4. Re-read booking after reconciliation.

        const booking =
            await findParticipantBookingDetail(
                tx,
                lenderId,
                bookingId
            );

        if (!booking) {
            throw new Error(
                "Booking disappeared during approval"
            );
        }

        // 5. State and idempotency checks.

        if (booking.status === "EXPIRED") {
            return failure(
                new AppError(
                    409,
                    "BOOKING_EXPIRED",
                    "Booking has expired"
                )
            );
        }

        if (booking.status === "CONFIRMED") {
            return success(
                mapBookingDetail(
                    booking,
                    lenderId,
                    clock,
                    false
                )
            );
        }

        if (
            booking.status === "REJECTED" &&
            booking.closedReason === "BOOKING_CONFLICT"
        ) {
            return failure(
                new AppError(
                    409,
                    "BOOKING_CONFLICT",
                    "Requested dates are no longer available"
                )
            );
        }

        if (booking.status !== "PENDING") {
            return failure(
                new AppError(
                    409,
                    "INVALID_STATE",
                    "Booking cannot be approved",
                    { status: booking.status }
                )
            );
        }

        if (booking.listing.status !== "PUBLISHED") {
            return failure(
                new AppError(
                    409,
                    "LISTING_UNAVAILABLE",
                    "Listing is no longer available"
                )
            );
        }

        // 6. Validate dates and availability.

        const startDate = formatDateOnly(
            booking.startDate
        );

        const endDate = formatDateOnly(
            booking.endDate
        );

        if (startDate < clock.today) {
            return failure(
                new AppError(
                    409,
                    "BOOKING_EXPIRED",
                    "Scheduled pickup date has passed"
                )
            );
        }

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
                    "Requested dates are no longer available"
                )
            );
        }

        // 7. Revalidate borrower contact consent.

        const borrower = actors.find(
            actor => actor?.id === booking.borrower.id
        );

        const lender = actors.find(
            actor => actor?.id === lenderId
        );

        if (
            !borrower ||
            (
                booking.borrowerContactEmail !== null &&
                booking.borrowerContactEmail !== borrower.email
            ) ||
            (
                booking.borrowerContactPhone !== null &&
                booking.borrowerContactPhone !== borrower.phone
            )
        ) {
            return failure(
                new AppError(
                    409,
                    "CONTACT_CHANGED",
                    "Borrower contact details have changed. Cancel and rebook"
                )
            );
        }

        if (!lender) {
            return failure(
                new AppError(
                    401,
                    "INVALID_SESSION",
                    "User no longer exists"
                )
            );
        }

        if (!lender.collegeId) {
            return failure(
                new AppError(
                    403,
                    "ONBOARDING_REQUIRED",
                    "Complete onboarding before approving bookings"
                )
            );
        }

        const contact = captureSelectedContact(
            lender,
            input.contactMethods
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

        // 8. Create all reservation claims.

        const insertedDays = await insertReservationClaims(
            tx,
            listingId,
            bookingId,
            startDate,
            endDate,
            clock.now
        );

        if (
            insertedDays !==
            inclusiveDays(startDate, endDate)
        ) {
            throw new Error(
                "Reservation claim count mismatch"
            );
        }

        // 9. Transition PENDING -> CONFIRMED.

        const updated = await confirmPendingBooking(
            tx,
            bookingId,
            contact,
            clock.now
        );

        if (updated.count !== 1) {
            throw new Error(
                "Booking confirmation state mismatch"
            );
        }

        // 10. Reject every overlapping pending request.
        // The approved booking is no longer PENDING.

        await rejectListingPendingBookings(
            tx,
            listingId,
            clock.now,
            {
                reason: "BOOKING_CONFLICT",
                startDate,
                endDate,
            }
        );

        // 11. Notify approved borrower.

        await insertBookingNotification(
            tx,
            {
                bookingId,
                recipientId: booking.borrower.id,
                eventType: "BOOKING_CONFIRMED",
                now: clock.now,
            }
        );

        // 12. Return fresh committed-state projection.

        const confirmed =
            await findParticipantBookingDetail(
                tx,
                lenderId,
                bookingId
            );

        if (!confirmed) {
            throw new Error(
                "Confirmed booking not found"
            );
        }

        return success(
            mapBookingDetail(
                confirmed,
                lenderId,
                clock,
                false
            )
        );
        }).catch(async (error: unknown) => {

        if (
            !isNamedUniqueConstraintError(
                error,
                "calendar_claims_pk"
            )
        ) {
            throw error;
        }

        // Original transaction has already rolled back.
        // Persist reconciliation separately, without
        // retrying the approval.

        await runListingTransaction(async tx => {
            if (!await lockListing(tx, listingId)) {
                return;
            }

            const listing = await findBookingListing(
                tx,
                listingId
            );

            if (!listing) {
                return;
            }

            const clock = await readDatabaseClock(tx);

            await reconcileListingBookings(
                tx,
                listingId,
                listing.ownerId,
                clock
            );
        });

        return failure(
            new AppError(
                409,
                "BOOKING_CONFLICT",
                "Requested dates are no longer available"
            )
        );
    });

    return unwrap(outcome);
}

// ====================
// Shared close command
// ====================

async function closeBooking(
    userId: string,
    bookingId: string,
    action: "reject" | "cancel",
    reason?: string,
): Promise<BookingDetailDto> {

    const identity =
        await findParticipantBookingIdentity(
            prisma,
            userId,
            bookingId
        );

    if (!identity) {
        throw new AppError(
            404,
            "NOT_FOUND",
            "Booking not found"
        );
    }

    if (
        action === "reject" &&
        identity.listing.ownerId !== userId
    ) {
        throw new AppError(
            403,
            "FORBIDDEN",
            "Only the lender can reject this booking"
        );
    }

    const { listingId } = identity;

    const outcome = await runListingTransaction<
        MutationOutcome<BookingDetailDto>
    >(async tx => {

        // 1. Acquire the listing lock.

        if (!await lockListing(tx, listingId)) {
            return failure(listingNotFound());
        }

        const listing = await findBookingListing(
            tx,
            listingId
        );

        if (!listing) {
            return failure(listingNotFound());
        }

        // 2. Reconcile stale booking states.

        const clock = await readDatabaseClock(tx);

        await reconcileListingBookings(
            tx,
            listingId,
            listing.ownerId,
            clock
        );

        // 3. Read authoritative booking state.

        const booking =
            await findParticipantBookingDetail(
                tx,
                userId,
                bookingId
            );

        if (!booking) {
            return failure(
                new AppError(
                    404,
                    "NOT_FOUND",
                    "Booking not found"
                )
            );
        }

        const role = getBookingRole(
            userId,
            booking.listing.owner.id,
            booking.borrower.id
        );

        if (
            action === "reject" &&
            role !== "LENDER"
        ) {
            return failure(
                new AppError(
                    403,
                    "FORBIDDEN",
                    "Only the lender can reject this booking"
                )
            );
        }

        // 4. Expiry and idempotency.

        if (booking.status === "EXPIRED") {
            return failure(
                new AppError(
                    409,
                    "BOOKING_EXPIRED",
                    "Booking has expired"
                )
            );
        }

        const repeatedRejection =
            action === "reject" &&
            booking.status === "REJECTED" &&
            booking.closedReason === "MANUAL_REJECTION";

        const repeatedCancellation =
            action === "cancel" &&
            booking.status === "CANCELLED" &&
            booking.cancelledById === userId;

        if (repeatedRejection || repeatedCancellation) {
            return success(
                mapBookingDetail(
                    booking,
                    userId,
                    clock,
                    false
                )
            );
        }

        // 5. Validate state and actor.

        if (
            booking.status !== "PENDING" &&
            booking.status !== "CONFIRMED"
        ) {
            return failure(
                new AppError(
                    409,
                    "INVALID_STATE",
                    "Booking cannot be closed",
                    { status: booking.status }
                )
            );
        }

        if (
            action === "reject" &&
            booking.status !== "PENDING"
        ) {
            return failure(
                new AppError(
                    409,
                    "INVALID_STATE",
                    "Only pending bookings can be rejected"
                )
            );
        }

        if (
            action === "cancel" &&
            booking.status === "PENDING" &&
            role !== "BORROWER"
        ) {
            return failure(
                new AppError(
                    403,
                    "FORBIDDEN",
                    "Lenders must reject pending bookings"
                )
            );
        }

        const wasConfirmed =
            booking.status === "CONFIRMED";

        if (
            wasConfirmed &&
            action === "cancel" &&
            !reason?.trim()
        ) {
            return failure(
                new AppError(
                    400,
                    "VALIDATION_ERROR",
                    "Cancellation reason is required"
                )
            );
        }

        // 6. Transition state and clear contacts.

        const updated = await closeBookingRecord(
            tx,
            {
                bookingId,
                expectedStatus: booking.status,
                action,
                actorId: userId,
                reason,
                now: clock.now,
            }
        );

        if (updated.count !== 1) {
            throw new Error(
                "Booking closure state mismatch"
            );
        }

        // 7. Release confirmed reservation claims.

        if (wasConfirmed) {
            const released =
                await releaseBookingReservations(
                    tx,
                    listingId,
                    bookingId
                );

            const expectedDays = inclusiveDays(
                formatDateOnly(booking.startDate),
                formatDateOnly(booking.endDate)
            );

            if (released.count !== expectedDays) {
                throw new Error(
                    "Reservation release count mismatch"
                );
            }
        }

        // 8. Insert notification intent.

        if (action === "reject") {
            await insertBookingNotification(
                tx,
                {
                    bookingId,
                    recipientId: booking.borrower.id,
                    eventType: "BOOKING_REJECTED",
                    now: clock.now,
                }
            );
        } else if (wasConfirmed) {
            const recipientId = role === "LENDER"
                ? booking.borrower.id
                : booking.listing.owner.id;

            await insertBookingNotification(
                tx,
                {
                    bookingId,
                    recipientId,
                    eventType: "BOOKING_CANCELLED",
                    now: clock.now,
                }
            );
        }

        // Pending cancellations require no email intent.

        // 9. Return fresh result.

        const closed =
            await findParticipantBookingDetail(
                tx,
                userId,
                bookingId
            );

        if (!closed) {
            throw new Error(
                "Closed booking not found"
            );
        }

        return success(
            mapBookingDetail(
                closed,
                userId,
                clock,
                false
            )
        );
    });

    return unwrap(outcome);
}

// ====================
// Reject booking
// ====================

export function rejectBooking(
    userId: string,
    bookingId: string,
    input: RejectBookingInput,
) {
    return closeBooking(
        userId,
        bookingId,
        "reject",
        input.reason
    );
}

// ====================
// Cancel booking
// ====================

export function cancelBooking(
    userId: string,
    bookingId: string,
    input: CancelBookingInput,
) {
    return closeBooking(
        userId,
        bookingId,
        "cancel",
        input.reason
    );
}