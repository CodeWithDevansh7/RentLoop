import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { ListingCard } from "@/features/listings/components/listing-card";
import {
    MarketplaceFilters,
    type MarketplaceFilterValues,
} from "@/features/listings/components/marketplace-filters";
import {
    getCategories,
    getListings,
} from "@/features/listings/listings-api";
import type {
    Category,
    ListingSort,
    ListingSummary,
} from "@/features/listings/listing.types";

const PAGE_LIMIT = 20;

const VALID_SORTS: ListingSort[] = ["newest", "price_asc", "price_desc"];

function parseSort(value: string | null): ListingSort {
    return VALID_SORTS.includes(value as ListingSort)
        ? (value as ListingSort)
        : "newest";
}

function parsePaginationValue(
    value: string | null,
    fallback: number,
    maximum: number
): number {
    if (!value || !/^[1-9]\d*$/.test(value)) {
        return fallback;
    }

    const parsed = Number(value);

    return parsed <= maximum ? parsed : fallback;
}

export default function MarketplacePage() {
    const [searchParams, setSearchParams] = useSearchParams();

    const filterValues = useMemo<MarketplaceFilterValues>(() => ({
        q: searchParams.get("q") ?? "",
        category: searchParams.get("category") ?? "",
        collegeId: searchParams.get("collegeId") ?? "",
        minPrice: searchParams.get("minPrice") ?? "",
        maxPrice: searchParams.get("maxPrice") ?? "",
        startDate: searchParams.get("startDate") ?? "",
        endDate: searchParams.get("endDate") ?? "",
        sort: parseSort(searchParams.get("sort")),
    }), [searchParams]);

    const page = parsePaginationValue(
        searchParams.get("page"),
        1,
        1000
    );

    const limit = parsePaginationValue(
        searchParams.get("limit"),
        PAGE_LIMIT,
        50
    );

    const [categories, setCategories] = useState<Category[]>([]);
    const [categoriesLoading, setCategoriesLoading] = useState(true);
    const [categoriesError, setCategoriesError] = useState("");

    const [listings, setListings] = useState<ListingSummary[]>([]);
    const [meta, setMeta] = useState({
        page: 1,
        limit,
        hasNext: false,
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [reloadToken, setReloadToken] = useState(0);
    const requestSeq = useRef(0);

    useEffect(() => {
        const controller = new AbortController();

        setCategoriesLoading(true);
        setCategoriesError("");

        getCategories(controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) {
                    setCategories(result.data);
                }
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setCategories([]);
                    setCategoriesError("Unable to load categories.");
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setCategoriesLoading(false);
                }
            });

        return () => controller.abort();
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const currentSeq = ++requestSeq.current;

        setLoading(true);
        setError("");

        getListings(
            {
                q: filterValues.q || undefined,
                category: filterValues.category || undefined,
                collegeId: filterValues.collegeId || undefined,
                minPrice: filterValues.minPrice || undefined,
                maxPrice: filterValues.maxPrice || undefined,
                startDate: filterValues.startDate || undefined,
                endDate: filterValues.endDate || undefined,
                sort: filterValues.sort,
                page,
                limit,
            },
            controller.signal
        )
            .then((result) => {
                if (controller.signal.aborted || requestSeq.current !== currentSeq) {
                    return;
                }

                setListings(result.data);
                setMeta(
                    result.meta ?? {
                        page,
                        limit,
                        hasNext: false,
                    }
                );
            })
            .catch((err) => {
                if (controller.signal.aborted || requestSeq.current !== currentSeq) {
                    return;
                }

                setListings([]);
                setMeta({
                    page,
                    limit,
                    hasNext: false,
                });
                setError(
                    err instanceof ApiError
                        ? err.message
                        : "Unable to load listings."
                );
            })
            .finally(() => {
                if (!controller.signal.aborted && requestSeq.current === currentSeq) {
                    setLoading(false);
                }
            });

        return () => controller.abort();
    }, [filterValues, page, limit, reloadToken]);

    function handleApplyFilters(next: MarketplaceFilterValues) {
        const params = new URLSearchParams();

        if (next.q) params.set("q", next.q);
        if (next.category) params.set("category", next.category);
        if (next.collegeId) params.set("collegeId", next.collegeId);
        if (next.minPrice) params.set("minPrice", next.minPrice);
        if (next.maxPrice) params.set("maxPrice", next.maxPrice);
        if (next.startDate) params.set("startDate", next.startDate);
        if (next.endDate) params.set("endDate", next.endDate);
        if (next.sort !== "newest") params.set("sort", next.sort);

        // Reset to page 1 whenever filters change.
        params.set("page", "1");
        params.set("limit", String(limit));

        setSearchParams(params);
    }

    function handleClearFilters() {
        setSearchParams(
            new URLSearchParams({
                page: "1",
                limit: String(limit),
            })
        );
    }

    function handlePageChange(nextPage: number) {
        const params = new URLSearchParams(searchParams);
        params.set("page", String(nextPage));
        setSearchParams(params);
    }

    return (
        <div className="min-h-screen bg-background">
            <AppHeader />

            <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
                <div className="space-y-1">
                    <h1 className="text-2xl font-semibold tracking-tight">
                        Marketplace
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Browse items available for rent from college communities.
                    </p>
                </div>

                <MarketplaceFilters
                    categories={categories}
                    categoriesLoading={categoriesLoading}
                    categoriesError={categoriesError}
                    values={filterValues}
                    onApply={handleApplyFilters}
                    onClear={handleClearFilters}
                />

                {loading && (
                    <div
                        role="status"
                        className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground"
                    >
                        Loading listings...
                    </div>
                )}

                {!loading && error && (
                    <div
                        role="alert"
                        className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-6 text-center text-sm text-destructive"
                    >
                        <p>{error}</p>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setReloadToken((token) => token + 1)}
                        >
                            Retry
                        </Button>
                    </div>
                )}

                {!loading && !error && listings.length === 0 && (
                    <div className="space-y-3 rounded-lg border bg-card p-8 text-center">
                        <p className="text-sm text-muted-foreground">
                            No listings matched your filters.
                        </p>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleClearFilters}
                        >
                            Clear filters
                        </Button>
                    </div>
                )}

                {!loading && !error && listings.length > 0 && (
                    <section aria-label="Listings" className="space-y-6">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {listings.map((listing) => (
                                <ListingCard key={listing.id} listing={listing} />
                            ))}
                        </div>

                        <nav
                            aria-label="Pagination"
                            className="flex flex-wrap items-center justify-between gap-4 border-t pt-4 text-sm"
                        >
                            <span className="text-muted-foreground">
                                Page {meta.page} · Showing up to {meta.limit} per page
                            </span>

                            <div className="flex items-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={meta.page <= 1 || loading}
                                    onClick={() => handlePageChange(meta.page - 1)}
                                >
                                    Previous
                                </Button>

                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={!meta.hasNext || loading || meta.page >= 1000}
                                    onClick={() => handlePageChange(meta.page + 1)}
                                >
                                    Next
                                </Button>
                            </div>
                        </nav>
                    </section>
                )}
            </main>
        </div>
    );
}
