export type ListingCondition = "LIKE_NEW" | "GOOD" | "FAIR" | "POOR";

export type ListingStatus = "PUBLISHED" | "PAUSED" | "ARCHIVED";

export type ListingSort = "newest" | "price_asc" | "price_desc";

export interface Category {
    id: number;
    slug: string;
    name: string;
}

export interface College {
    id: string;
    name: string;
}

export interface PublicUser {
    id: string;
    name: string;
    avatarUrl: string | null;
}

export interface ListingImage {
    id: string;
    url: string;
    position: number;
}

export interface RatingSummary {
    average: number | null;
    count: number;
}

export interface ListingReview {
    bookingId: string;
    author: PublicUser;
    rating: number;
    comment: string | null;
    createdAt: string;
}

export interface ListingReviewsParams {
    page?: number;
    limit?: number;
}

export interface ListingSummary {
    id: string;
    title: string;
    category: Category;
    college: College;
    condition: ListingCondition;
    dailyPrice: string;
    currency: "INR";
    maxRentalDays: number;
    coverImage: ListingImage;
    rating: RatingSummary;
    owner: PublicUser;
    createdAt: string;
    status: ListingStatus;
}

export interface ListingDetail extends ListingSummary {
    description: string;
    preferredPickupLocation: string;
    usageInstructions: string | null;
    images: ListingImage[];
    updatedAt: string;
}

export type CalendarDayState =
    | "AVAILABLE"
    | "RESERVED"
    | "BLOCKED"
    | "PAST"
    | "PHYSICALLY_UNAVAILABLE"
    | "UNAVAILABLE";

export interface AvailabilityCalendarDay {
    date: string;
    state: CalendarDayState;
}

export interface ListingAvailability {
    listingId: string;
    startDate: string;
    endDate: string;
    today: string;
    timeZone: string;
    listingStatus: ListingStatus;
    days: AvailabilityCalendarDay[];
    currentlyOverdue: boolean;
}

export interface BrowseListingsParams {
    q?: string;
    category?: string;
    collegeId?: string;
    minPrice?: string;
    maxPrice?: string;
    startDate?: string;
    endDate?: string;
    sort?: ListingSort;
    page?: number;
    limit?: number;
}

export interface ListingFieldsInput {
    title: string;
    description: string;
    categorySlug: string;
    condition: ListingCondition;
    dailyPrice: string;
    preferredPickupLocation: string;
    usageInstructions: string | null;
    maxRentalDays: number;
}

export type UpdateListingInput = Partial<ListingFieldsInput> & {
    useProfileCollege?: true;
};

export type GalleryOrderItem =
    | { imageId: string }
    | { uploadIndex: number };

export interface GalleryReplacementInput {
    order: GalleryOrderItem[];
}

export type GalleryEditorItem =
    | {
        kind: "existing";
        id: string;
        url: string;
    }
    | {
        kind: "new";
        key: string;
        file: File;
        previewUrl: string;
    };

export interface MyListingsParams {
    status?: ListingStatus;
    page?: number;
    limit?: number;
}

export interface UpdateListingStatusResult {
    listing: ListingDetail;
    rejectedPendingCount: number;
}

export interface BlockDatesResult {
    listingId: string;
    startDate: string;
    endDate: string;
    addedDays: number;
    rejectedPendingCount: number;
}

export interface UnblockDatesResult {
    listingId: string;
    startDate: string;
    endDate: string;
    removedDays: number;
}
