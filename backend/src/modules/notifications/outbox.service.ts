import { env } from "../../config/env.js";

import {
    formatDateOnly,
} from "../../utils/calendar-date.js";

import {
    EMAIL_EVENT_TYPES,
} from "../email/email.types.js";

import type {
    EmailEventType,
    EmailProvider,
    EmailDeliveryResult,
} from "../email/email.types.js";

import {
    createEmailTemplate,
} from "../email/email.templates.js";

import {
    claimNextNotification,
    readClaimedNotification,
    finalizeNotification,
} from "./outbox.repository.js";

import type {
    NotificationUpdate,
} from "./outbox.repository.js";

const MAX_ATTEMPTS = 5;

type NotificationPayload = NonNullable<
    Awaited<ReturnType<typeof readClaimedNotification>>
>;

function isEmailEventType(
    value: string,
): value is EmailEventType {
    return EMAIL_EVENT_TYPES.some(
        eventType => eventType === value
    );
}

// ====================
// Recipient eligibility
// ====================

function isRecipientAllowed(
    eventType: EmailEventType,
    notification: NotificationPayload,
): boolean {
    const { booking, recipientId } = notification;

    const ownerId = booking.listing.ownerId;
    const borrowerId = booking.borrowerId;

    switch (eventType) {
        case "BOOKING_REQUESTED":
            return recipientId === ownerId;

        case "BOOKING_CONFIRMED":
        case "BOOKING_REJECTED":
        case "RETURN_DUE":
        case "RETURN_OVERDUE":
            return recipientId === borrowerId;

        case "BOOKING_EXPIRED":
            return (
                recipientId === borrowerId ||
                (
                    booking.closedReason === "NO_SHOW" &&
                    recipientId === ownerId
                )
            );

        case "BOOKING_CANCELLED":
            return (
                booking.approvedAt !== null &&
                (
                    (
                        booking.cancelledById === ownerId &&
                        recipientId === borrowerId
                    ) ||
                    (
                        booking.cancelledById === borrowerId &&
                        recipientId === ownerId
                    )
                )
            );
    }
}

// ====================
// Reminder eligibility
// ====================

function isReminderEligible(
    eventType: EmailEventType,
    notification: NotificationPayload,
): boolean {
    if (
        eventType !== "RETURN_DUE" &&
        eventType !== "RETURN_OVERDUE"
    ) {
        return true;
    }

    const { booking, clock } = notification;

    if (booking.status !== "ACTIVE") {
        return false;
    }

    const endDate = formatDateOnly(booking.endDate);

    if (eventType === "RETURN_DUE") {
        return endDate === clock.today;
    }

    return endDate < clock.today;
}

// ====================
// Delivery outcome
// ====================

export function getNotificationUpdate(
    result: EmailDeliveryResult,
    attempts: number,
): NotificationUpdate {
    switch (result.status) {
        case "accepted":
            return {
                status: "SENT",
                reason: null,
            };

        case "retryable":
            if (attempts >= MAX_ATTEMPTS) {
                return {
                    status: "FAILED",
                    reason: result.reason,
                };
            }

            return {
                status: "PENDING",
                reason: result.reason,
                retryDelaySeconds:
                    60 * (2 ** (attempts - 1)),
            };

        case "permanent":
            return {
                status: "FAILED",
                reason: result.reason,
            };

        case "uncertain":
            return {
                status: "UNCERTAIN",
                reason: result.reason,
            };
    }
}

// ====================
// Process one notification
// ====================

export async function processNextNotification(
    provider: EmailProvider,
): Promise<boolean> {
    const claim = await claimNextNotification();

    if (!claim) {
        return false;
    }

    const notification = await readClaimedNotification(
        claim
    );

    // Claim ownership or lease may no longer be valid.

    if (!notification) {
        return true;
    }

    const { eventType } = notification;

    if (!isEmailEventType(eventType)) {
        await finalizeNotification(claim, {
            status: "FAILED",
            reason: "INVALID_EVENT_TYPE",
        });

        return true;
    }

    if (!isRecipientAllowed(eventType, notification)) {
        await finalizeNotification(claim, {
            status: "FAILED",
            reason: "INVALID_EVENT_RECIPIENT",
        });

        return true;
    }

    if (!isReminderEligible(eventType, notification)) {
        await finalizeNotification(claim, {
            status: "SKIPPED",
            reason: "REMINDER_NOT_ELIGIBLE",
        });

        return true;
    }

    // Avoid starting a 10-second provider request
    // when insufficient lease time remains.

    const remainingLeaseMs =
        notification.leaseUntil!.getTime() -
        notification.clock.now.getTime();

    if (remainingLeaseMs <= 15_000) {
        await finalizeNotification(
            claim,
            getNotificationUpdate(
                {
                    status: "retryable",
                    reason: "INSUFFICIENT_LEASE_TIME",
                },
                claim.attempts
            )
        );

        return true;
    }

    const template = createEmailTemplate({
        eventType,
        bookingId: notification.booking.id,
        endDate: formatDateOnly(
            notification.booking.endDate
        ),
        appOrigin: env.APP_ORIGIN,
    });

    let result: EmailDeliveryResult;

    // External network call, outside all transactions.

    try {
        result = await provider.send({
            to: notification.recipient.email,
            subject: template.subject,
            text: template.text,

            // Always reuse the durable outbox ID.
            idempotencyKey: notification.id,
        });
    } catch {
        result = {
            status: "uncertain",
            reason: "PROVIDER_UNEXPECTED_FAILURE",
        };
    }

    await finalizeNotification(
        claim,
        getNotificationUpdate(result, claim.attempts)
    );

    return true;
}