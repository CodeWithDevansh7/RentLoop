import type {
    EmailEventType,
} from "./email.types.js";

interface EmailTemplateInput {
    eventType: EmailEventType;
    bookingId: string;
    endDate: string;
    appOrigin: string;
}

const templates = {
    BOOKING_REQUESTED: {
        subject: "New rental request",
        message: "You have received a new rental request.",
    },

    BOOKING_CONFIRMED: {
        subject: "Rental request approved",
        message: "Your rental request has been approved.",
    },

    BOOKING_REJECTED: {
        subject: "Rental request rejected",
        message: "Your rental request has been rejected.",
    },

    BOOKING_CANCELLED: {
        subject: "Rental booking cancelled",
        message: "A rental booking has been cancelled.",
    },

    BOOKING_EXPIRED: {
        subject: "Rental booking expired",
        message: "A rental booking has expired.",
    },

    RETURN_DUE: {
        subject: "Rental return due today",
        message: "Your rented item is scheduled for return today.",
    },

    RETURN_OVERDUE: {
        subject: "Rental return overdue",
        message: "Your rented item is overdue for return.",
    },
} satisfies Record<
    EmailEventType,
    { subject: string; message: string }
>;

export function createEmailTemplate(
    input: EmailTemplateInput,
) {
    const template = templates[input.eventType];

    const bookingUrl = new URL(
        `/bookings/${encodeURIComponent(input.bookingId)}`,
        input.appOrigin
    ).toString();

    const returnInfo =
        input.eventType === "RETURN_DUE" ||
        input.eventType === "RETURN_OVERDUE"
            ? `\nScheduled return date: ${input.endDate} (IST)\n`
            : "";

    return {
        subject: `RentLoop — ${template.subject}`,

        text: [
            template.message,
            returnInfo,
            `View booking: ${bookingUrl}`,
            "",
            "RentLoop",
        ].filter(Boolean).join("\n"),
    };
}