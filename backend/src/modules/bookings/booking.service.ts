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
    lockBookingForLifecycle,
    activateConfirmedBooking,
    completeActiveBooking,
    releaseReservationsAfterReturn, 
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
    BookingDetailRow,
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
    BookingRole,
    GeneratedVerificationCodeDto,
    VerifyVerificationCodeInput,
    VerificationOperation,
} from "./booking.types.js";

import {
    getPageResult,
} from "../../utils/pagination.js";

import {
    isNamedUniqueConstraintError,
} from "../../utils/database-error.js";

import { env } from "../../config/env.js";

import {
    generateLockedVerificationCode,
    verifyAndConsumeLockedCode,
} from "../verification/verification.service.js";


const verificationSecret = Buffer.from(
    env.VERIFICATION_SECRET,
    "hex"
);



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

async function isHandoverAvailable(
    tx: Prisma.TransactionClient,
    booking: BookingDetailRow,
    clock: ListingActionClock,
): Promise<boolean> {

    if (booking.status !== "CONFIRMED") {
        return false;
    }

    const startDate = formatDateOnly(
        booking.startDate
    );

    const endDate = formatDateOnly(
        booking.endDate
    );

    if (
        clock.today < startDate ||
        clock.today > endDate
    ) {
        return false;
    }

    const physical = await getListingPhysicalAvailability(
        tx,
        booking.listing.id,
        clock.today
    );

    return !physical.physicallyUnavailableToday;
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
            approvalAvailable,
            await isHandoverAvailable(tx, booking, clock)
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
                    false,
                    await isHandoverAvailable(tx, booking, clock)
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
                false,
                await isHandoverAvailable(tx, confirmed, clock)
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



// ====================
// Verified handover
// ====================

async function runRentalLifecycleCommand<T>(
    userId: string,
    bookingId: string,
    operation: VerificationOperation,
    requiredRole: BookingRole,
    command: (
        tx: Prisma.TransactionClient,
        clock: ListingActionClock,
        listingId: string,
    ) => Promise<MutationOutcome<T>>,
): Promise<T> {

    // Preflight authorization before acquiring locks.

    const identity = await findParticipantBookingIdentity(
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

    const role = getBookingRole(
        userId,
        identity.listing.ownerId,
        identity.borrowerId
    );

    if (role !== requiredRole) {
        throw new AppError(
            403,
            "FORBIDDEN",
            "You cannot perform this rental action"
        );
    }

    const { listingId } = identity;

    const outcome = await runListingTransaction<
        MutationOutcome<T>
    >(async tx => {

        // 1. Stable listing lock always comes first.

        if (!await lockListing(tx, listingId)) {
            return failure(listingNotFound());
        }

        // 2. Lock the target booking before its challenge.

        if (!await lockBookingForLifecycle(
            tx,
            listingId,
            bookingId
        )) {
            return failure(
                new AppError(
                    404,
                    "NOT_FOUND",
                    "Booking not found"
                )
            );
        }

        // 3. Obtain database time after acquiring locks.

        const clock = await readDatabaseClock(tx);

        await reconcileListingBookings(
            tx,
            listingId,
            identity.listing.ownerId,
            clock
        );

        // 4. Fresh booking state after reconciliation.

        const booking = await findParticipantBookingDetail(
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

        const currentRole = getBookingRole(
            userId,
            booking.listing.owner.id,
            booking.borrower.id
        );

        if (currentRole !== requiredRole) {
            return failure(
                new AppError(
                    403,
                    "FORBIDDEN",
                    "You cannot perform this rental action"
                )
            );
        }

        // Return requires ACTIVE state but has no scheduled
        // date or physical availability restriction.

        if (operation === "RETURN") {
            if (booking.status !== "ACTIVE") {
                return failure(
                    new AppError(
                        409,
                        "INVALID_STATE",
                        "Only active bookings allow return",
                        { status: booking.status }
                    )
                );
            }

            return command(tx, clock, listingId);
        }

        // 5. Validate lifecycle.

        if (booking.status === "EXPIRED") {
            return failure(
                new AppError(
                    409,
                    "BOOKING_EXPIRED",
                    "Booking has expired"
                )
            );
        }

        if (booking.status !== "CONFIRMED") {
            return failure(
                new AppError(
                    409,
                    "INVALID_STATE",
                    "Only confirmed bookings allow handover",
                    { status: booking.status }
                )
            );
        }

        // 6. Validate inclusive IST rental dates.

        const startDate = formatDateOnly(
            booking.startDate
        );

        const endDate = formatDateOnly(
            booking.endDate
        );

        if (
            clock.today < startDate ||
            clock.today > endDate
        ) {
            return failure(
                new AppError(
                    409,
                    "INVALID_STATE",
                    "Handover is only allowed during scheduled rental dates"
                )
            );
        }

        // 7. Physical possession is independent of reservations.

        const physical = await getListingPhysicalAvailability(
            tx,
            listingId,
            clock.today
        );

        if (physical.hasActiveRental) {
            return failure(
                new AppError(
                    409,
                    "ACTIVE_RENTAL_EXISTS",
                    "This item is currently with another borrower"
                )
            );
        }

        if (physical.physicallyUnavailableToday) {
            return failure(
                new AppError(
                    409,
                    "TURNOVER_UNAVAILABLE",
                    "This item cannot be handed over again today"
                )
            );
        }

        // 8. Execute generation or verification
        // using the same transaction.

        return command(tx, clock, listingId);

    }).catch(async (error: unknown) => {

        if (
            operation !== "HANDOVER" ||
            !isNamedUniqueConstraintError(
                error,
                "bookings_one_active_per_listing_uq"
            )
        ) {
            throw error;
        }

        // The failed transaction has rolled back,
        // including any code consumption.
        // Reconcile separately without retrying handover.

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
                "ACTIVE_RENTAL_EXISTS",
                "This item already has an active rental"
            )
        );
    });

    return unwrap(outcome);
}


export function generateHandoverCode(
    borrowerId: string,
    bookingId: string,
): Promise<GeneratedVerificationCodeDto> {

    return runRentalLifecycleCommand(
        borrowerId,
        bookingId,
        "HANDOVER",
        "BORROWER",

        (tx, clock) =>
            generateLockedVerificationCode(tx, {
                bookingId,
                operation: "HANDOVER",
                now: clock.now,
                secret: verificationSecret,
            })
    );
}

export function verifyHandoverCode(
    lenderId: string,
    bookingId: string,
    input: VerifyVerificationCodeInput,
): Promise<BookingDetailDto> {

    return runRentalLifecycleCommand(
        lenderId,
        bookingId,
        "HANDOVER",
        "LENDER",

        async (tx, clock) => {

            const verification =
                await verifyAndConsumeLockedCode(
                    tx,
                    {
                        bookingId,
                        operation: "HANDOVER",
                        now: clock.now,
                        secret: verificationSecret,
                    },
                    input.code
                );

            if (!verification.ok) {
                return verification;
            }

            // Code consumption and booking activation
            // must commit or roll back together.

            const activated = await activateConfirmedBooking(
                tx,
                bookingId,
                clock.now
            );

            if (activated.count !== 1) {
                throw new Error(
                    "Handover transition count mismatch"
                );
            }

            const booking = await findParticipantBookingDetail(
                tx,
                lenderId,
                bookingId
            );

            if (!booking) {
                throw new Error(
                    "Activated booking not found"
                );
            }

            return success(
                mapBookingDetail(
                    booking,
                    lenderId,
                    clock,
                    false
                )
            );
        }
    );
}


// ====================
// Generate return code
// ====================

export function generateReturnCode(
    lenderId: string,
    bookingId: string,
): Promise<GeneratedVerificationCodeDto> {

    return runRentalLifecycleCommand(
        lenderId,
        bookingId,
        "RETURN",
        "LENDER",

        (tx, clock) =>
            generateLockedVerificationCode(tx, {
                bookingId,
                operation: "RETURN",
                now: clock.now,
                secret: verificationSecret,
            })
    );
}

// ====================
// Verify return code
// ====================

export function verifyReturnCode(
    borrowerId: string,
    bookingId: string,
    input: VerifyVerificationCodeInput,
): Promise<BookingDetailDto> {

    return runRentalLifecycleCommand(
        borrowerId,
        bookingId,
        "RETURN",
        "BORROWER",

        async (tx, clock, listingId) => {

            const verification =
                await verifyAndConsumeLockedCode(
                    tx,
                    {
                        bookingId,
                        operation: "RETURN",
                        now: clock.now,
                        secret: verificationSecret,
                    },
                    input.code
                );

            if (!verification.ok) {
                return verification;
            }

            const completed = await completeActiveBooking(
                tx,
                bookingId,
                clock.now
            );

            if (completed.count !== 1) {
                throw new Error(
                    "Return transition count mismatch"
                );
            }

            const released =
                await releaseReservationsAfterReturn(
                    tx,
                    listingId,
                    bookingId,
                    clock.today
                );

            const booking = await findParticipantBookingDetail(
                tx,
                borrowerId,
                bookingId
            );

            if (!booking) {
                throw new Error(
                    "Completed booking not found"
                );
            }

            const endDate = formatDateOnly(
                booking.endDate
            );

            const expectedReleased =
                clock.today < endDate
                    ? inclusiveDays(clock.today, endDate) - 1
                    : 0;

            if (released !== expectedReleased) {
                throw new Error(
                    "Future reservation release count mismatch"
                );
            }

            return success(
                mapBookingDetail(
                    booking,
                    borrowerId,
                    clock,
                    false
                )
            );
        }
    );
}


export function reconcileExpiredListing(
    listingId: string,
): Promise<number> {
    return runListingTransaction(async tx => {
        if (!await lockListing(tx, listingId)) {
            return 0;
        }

        const listing = await findBookingListing(
            tx,
            listingId
        );

        if (!listing) {
            return 0;
        }

        const clock = await readDatabaseClock(tx);

        const result = await reconcileListingBookings(
            tx,
            listingId,
            listing.ownerId,
            clock
        );

        return result.expiredCount;
    });
}