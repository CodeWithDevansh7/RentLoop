import { apiRequest, publicRequest } from "../auth/auth-client";
import type { ApiSuccess } from "../auth/auth.types";

import type {
    BlockDatesResult,
    BrowseListingsParams,
    Category,
    College,
    GalleryOrderItem,
    ListingAvailability,
    ListingDetail,
    ListingFieldsInput,
    ListingReview,
    ListingReviewsParams,
    ListingStatus,
    ListingSummary,
    MyListingsParams,
    UnblockDatesResult,
    UpdateListingInput,
    UpdateListingStatusResult,
} from "./listing.types";

export function getCategories(
    signal?: AbortSignal
): Promise<ApiSuccess<Category[]>> {
    return publicRequest<Category[]>("/categories", { signal });
}

export function getColleges(
    params: { q?: string; page?: number; limit?: number },
    signal?: AbortSignal
): Promise<ApiSuccess<College[]>> {
    const search = new URLSearchParams({
        page: String(params.page ?? 1),
        limit: String(params.limit ?? 20),
    });

    if (params.q) {
        search.set("q", params.q);
    }

    return publicRequest<College[]>(`/colleges?${search.toString()}`, {
        signal,
    });
}

export function getListings(
    params: BrowseListingsParams,
    signal?: AbortSignal
): Promise<ApiSuccess<ListingSummary[]>> {
    const search = new URLSearchParams();

    if (params.q) search.set("q", params.q);
    if (params.category) search.set("category", params.category);
    if (params.collegeId) search.set("collegeId", params.collegeId);
    if (params.minPrice) search.set("minPrice", params.minPrice);
    if (params.maxPrice) search.set("maxPrice", params.maxPrice);
    if (params.startDate) search.set("startDate", params.startDate);
    if (params.endDate) search.set("endDate", params.endDate);
    if (params.sort) search.set("sort", params.sort);
    if (params.page) search.set("page", String(params.page));
    if (params.limit) search.set("limit", String(params.limit));

    const query = search.toString();

    return publicRequest<ListingSummary[]>(
        query ? `/listings?${query}` : "/listings",
        { signal }
    );
}

export function getListingDetail(
    listingId: string,
    signal?: AbortSignal
): Promise<ApiSuccess<ListingDetail>> {
    return publicRequest<ListingDetail>(
        `/listings/${encodeURIComponent(listingId)}`,
        { signal }
    );
}

export function getListingAvailability(
    listingId: string,
    startDate: string,
    endDate: string,
    signal?: AbortSignal
): Promise<ApiSuccess<ListingAvailability>> {
    const search = new URLSearchParams({
        startDate,
        endDate,
    });

    return publicRequest<ListingAvailability>(
        `/listings/${encodeURIComponent(listingId)}/availability?${search.toString()}`,
        { signal }
    );
}

export function getListingReviews(
    listingId: string,
    params: ListingReviewsParams = {},
    signal?: AbortSignal
): Promise<ApiSuccess<ListingReview[]>> {
    const search = new URLSearchParams();

    if (params.page !== undefined) search.set("page", String(params.page));
    if (params.limit !== undefined) search.set("limit", String(params.limit));

    const query = search.toString();

    return publicRequest<ListingReview[]>(
        query
            ? `/listings/${encodeURIComponent(listingId)}/reviews?${query}`
            : `/listings/${encodeURIComponent(listingId)}/reviews`,
        { signal }
    );
}

export function buildCreateListingFormData(
    input: ListingFieldsInput,
    images: File[]
): FormData {
    const formData = new FormData();
    formData.append("data", JSON.stringify(input));

    for (const image of images) {
        formData.append("images", image);
    }

    return formData;
}

export function buildReplaceListingImagesFormData(
    order: GalleryOrderItem[],
    files: File[]
): FormData {
    const formData = new FormData();
    formData.append("data", JSON.stringify({ order }));

    for (const file of files) {
        formData.append("images", file);
    }

    return formData;
}

export function createListing(
    input: ListingFieldsInput,
    images: File[],
    signal?: AbortSignal
): Promise<ApiSuccess<ListingDetail>> {
    return apiRequest<ListingDetail>("/listings", {
        method: "POST",
        body: buildCreateListingFormData(input, images),
        signal,
    });
}

export function updateListing(
    listingId: string,
    input: UpdateListingInput,
    signal?: AbortSignal
): Promise<ApiSuccess<ListingDetail>> {
    return apiRequest<ListingDetail>(
        `/listings/${encodeURIComponent(listingId)}`,
        {
            method: "PATCH",
            body: JSON.stringify(input),
            signal,
        }
    );
}

export function replaceListingImages(
    listingId: string,
    order: GalleryOrderItem[],
    files: File[],
    signal?: AbortSignal
): Promise<ApiSuccess<ListingDetail>> {
    return apiRequest<ListingDetail>(
        `/listings/${encodeURIComponent(listingId)}/images`,
        {
            method: "PUT",
            body: buildReplaceListingImagesFormData(order, files),
            signal,
        }
    );
}

export function getMyListings(
    params: MyListingsParams = {},
    signal?: AbortSignal
): Promise<ApiSuccess<ListingSummary[]>> {
    const search = new URLSearchParams();

    if (params.status) search.set("status", params.status);
    if (params.page) search.set("page", String(params.page));
    if (params.limit) search.set("limit", String(params.limit));

    const query = search.toString();

    return apiRequest<ListingSummary[]>(
        query ? `/users/me/listings?${query}` : "/users/me/listings",
        { signal }
    );
}

export function updateListingStatus(
    listingId: string,
    status: ListingStatus,
    signal?: AbortSignal
): Promise<ApiSuccess<UpdateListingStatusResult>> {
    return apiRequest<UpdateListingStatusResult>(
        `/listings/${encodeURIComponent(listingId)}/status`,
        {
            method: "PATCH",
            body: JSON.stringify({ status }),
            signal,
        }
    );
}

export function blockListingDates(
    listingId: string,
    startDate: string,
    endDate: string,
    signal?: AbortSignal
): Promise<ApiSuccess<BlockDatesResult>> {
    return apiRequest<BlockDatesResult>(
        `/listings/${encodeURIComponent(listingId)}/blocks`,
        {
            method: "PUT",
            body: JSON.stringify({ startDate, endDate }),
            signal,
        }
    );
}

export function unblockListingDates(
    listingId: string,
    startDate: string,
    endDate: string,
    signal?: AbortSignal
): Promise<ApiSuccess<UnblockDatesResult>> {
    const search = new URLSearchParams({
        startDate,
        endDate,
    });

    return apiRequest<UnblockDatesResult>(
        `/listings/${encodeURIComponent(listingId)}/blocks?${search.toString()}`,
        {
            method: "DELETE",
            signal,
        }
    );
}
