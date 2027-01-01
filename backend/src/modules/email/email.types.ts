export const EMAIL_EVENT_TYPES = [
    "BOOKING_REQUESTED",
    "BOOKING_CONFIRMED",
    "BOOKING_REJECTED",
    "BOOKING_CANCELLED",
    "BOOKING_EXPIRED",
    "RETURN_DUE",
    "RETURN_OVERDUE",
] as const;


export interface EmailMessage {
    to: string;
    subject: string;
    text: string;
    idempotencyKey: string;
}

export type EmailDeliveryResult =
| { status: "accepted" }
| { status: "retryable"; reason: string }
| { status: "permanent"; reason: string }
    | { status: "uncertain"; reason: string };
    
export interface EmailProvider {
    send(message: EmailMessage): Promise<EmailDeliveryResult>;
}

export type EmailEventType =
    (typeof EMAIL_EVENT_TYPES)[number];