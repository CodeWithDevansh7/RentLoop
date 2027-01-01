export interface ListingCounts {
    published: number;
    paused: number;
    archived: number;
}

export interface BookingCounts {
    pending: number;
    confirmed: number;
    active: number;
    overdue: number;
    completed: number;
    cancelled: number;
    rejected: number;
    expired: number;
    history: number;
}

export interface DashboardSummary {
    listingCounts: ListingCounts;
    incoming: BookingCounts;
    outgoing: BookingCounts;
    asOf: string;
}