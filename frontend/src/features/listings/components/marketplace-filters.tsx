import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getColleges } from "../listings-api";
import type {
    Category,
    College,
    ListingSort,
} from "../listing.types";
import {
    getIstToday,
    inclusiveDays,
    normalizeMoneyInput,
} from "../listing-utils";

export interface MarketplaceFilterValues {
    q: string;
    category: string;
    collegeId: string;
    minPrice: string;
    maxPrice: string;
    startDate: string;
    endDate: string;
    sort: ListingSort;
}

interface MarketplaceFiltersProps {
    categories: Category[];
    categoriesLoading: boolean;
    categoriesError: string;
    values: MarketplaceFilterValues;
    onApply: (next: MarketplaceFilterValues) => void;
    onClear: () => void;
}

export function MarketplaceFilters({
    categories,
    categoriesLoading,
    categoriesError,
    values,
    onApply,
    onClear,
}: MarketplaceFiltersProps) {
    const [draft, setDraft] = useState<MarketplaceFilterValues>(values);
    const [validationError, setValidationError] = useState("");
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
    const advancedFiltersId = useId();

    const activeAdvancedCount = [
        values.category,
        values.collegeId,
        values.minPrice,
        values.maxPrice,
        values.startDate,
        values.endDate,
        values.sort !== "newest" ? values.sort : "",
    ].filter(Boolean).length;

    const hasAnyActiveFilter = Boolean(values.q) || activeAdvancedCount > 0;

    // College search state reusing GET /api/v1/colleges.
    const [collegeSearch, setCollegeSearch] = useState("");
    const [collegeQuery, setCollegeQuery] = useState("");
    const [collegePage, setCollegePage] = useState(1);
    const [colleges, setColleges] = useState<College[]>([]);
    const [collegeHasNext, setCollegeHasNext] = useState(false);
    const [collegesLoading, setCollegesLoading] = useState(false);
    const [collegesError, setCollegesError] = useState("");

    useEffect(() => {
        setDraft(values);
    }, [values]);

    useEffect(() => {
        const controller = new AbortController();

        setCollegesLoading(true);
        setCollegesError("");

        getColleges(
            {
                q: collegeQuery || undefined,
                page: collegePage,
                limit: 20,
            },
            controller.signal
        )
            .then((result) => {
                if (controller.signal.aborted) return;

                setColleges(result.data);
                setCollegeHasNext(result.meta?.hasNext ?? false);
            })
            .catch(() => {
                if (controller.signal.aborted) return;

                setColleges([]);
                setCollegeHasNext(false);
                setCollegesError("Unable to load colleges.");
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setCollegesLoading(false);
                }
            });

        return () => controller.abort();
    }, [collegeQuery, collegePage]);

    function handleCollegeSearch() {
        setCollegePage(1);
        setCollegeQuery(collegeSearch.trim());
    }

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setValidationError("");

        const trimmedQ = draft.q.trim();

        let normalizedMin = "";
        if (draft.minPrice.trim()) {
            const parsed = normalizeMoneyInput(draft.minPrice);
            if (!parsed) {
                setValidationError("Minimum price must be a valid non-negative amount (up to 2 decimal places).");
                return;
            }
            normalizedMin = parsed;
        }

        let normalizedMax = "";
        if (draft.maxPrice.trim()) {
            const parsed = normalizeMoneyInput(draft.maxPrice);
            if (!parsed) {
                setValidationError("Maximum price must be a valid non-negative amount (up to 2 decimal places).");
                return;
            }
            normalizedMax = parsed;
        }

        if (
            normalizedMin &&
            normalizedMax &&
            BigInt(normalizedMin.replace(".", "")) >
                BigInt(normalizedMax.replace(".", ""))
        ) {
            setValidationError("Maximum price must be greater than or equal to minimum price.");
            return;
        }

        const hasStart = Boolean(draft.startDate);
        const hasEnd = Boolean(draft.endDate);

        if (hasStart !== hasEnd) {
            setValidationError("Please provide both start date and end date.");
            return;
        }

        if (hasStart && hasEnd) {
            const today = getIstToday();
            if (draft.startDate < today) {
                setValidationError("Start date cannot be in the past.");
                return;
            }

            const days = inclusiveDays(draft.startDate, draft.endDate);
            if (days < 1 || days > 30) {
                setValidationError("Date range must be between 1 and 30 inclusive days.");
                return;
            }
        }

        onApply({
            ...draft,
            q: trimmedQ,
            minPrice: normalizedMin,
            maxPrice: normalizedMax,
        });
    }

    function handleClear() {
        setValidationError("");
        setCollegeSearch("");
        setCollegeQuery("");
        setCollegePage(1);
        onClear();
    }

    const inputClass =
        "h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40";

    return (
        <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-lg border bg-card p-4"
        >
            {/* Always-visible search row + mobile Filters toggle */}
            <div className="flex flex-col gap-3 sm:grid sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
                <div className="space-y-1.5 sm:col-span-2">
                    <label htmlFor="filter-q" className="text-sm font-medium">
                        Search title
                    </label>
                    <div className="flex gap-2">
                        <input
                            id="filter-q"
                            type="search"
                            maxLength={100}
                            value={draft.q}
                            onChange={(event) =>
                                setDraft((prev) => ({
                                    ...prev,
                                    q: event.target.value,
                                }))
                            }
                            placeholder="e.g. calculator, tripod, textbook"
                            className={inputClass}
                        />
                        <Button type="submit" className="shrink-0 sm:hidden">
                            Search
                        </Button>
                    </div>
                </div>

                <div className="flex items-center justify-between gap-2 sm:hidden">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-expanded={mobileFiltersOpen}
                        aria-controls={advancedFiltersId}
                        onClick={() => setMobileFiltersOpen((prev) => !prev)}
                    >
                        <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                        <span>
                            {mobileFiltersOpen ? "Hide filters" : "Filters"}
                            {activeAdvancedCount > 0
                                ? ` (${activeAdvancedCount})`
                                : ""}
                        </span>
                    </Button>

                    {hasAnyActiveFilter && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={handleClear}
                        >
                            Clear filters
                        </Button>
                    )}
                </div>

                <div
                    className={`${mobileFiltersOpen ? "block" : "hidden"} space-y-1.5 sm:block`}
                >
                    <label htmlFor="filter-category" className="text-sm font-medium">
                        Category
                    </label>
                    <select
                        id="filter-category"
                        value={draft.category}
                        disabled={categoriesLoading}
                        onChange={(event) =>
                            setDraft((prev) => ({
                                ...prev,
                                category: event.target.value,
                            }))
                        }
                        className={inputClass}
                    >
                        <option value="">
                            {categoriesLoading ? "Loading categories..." : "All categories"}
                        </option>
                        {categories.map((category) => (
                            <option key={category.slug} value={category.slug}>
                                {category.name}
                            </option>
                        ))}
                    </select>
                    {categoriesError && (
                        <p role="alert" className="text-xs text-destructive">
                            {categoriesError}
                        </p>
                    )}
                </div>

                <div
                    className={`${mobileFiltersOpen ? "block" : "hidden"} space-y-1.5 sm:block`}
                >
                    <label htmlFor="filter-sort" className="text-sm font-medium">
                        Sort by
                    </label>
                    <select
                        id="filter-sort"
                        value={draft.sort}
                        onChange={(event) =>
                            setDraft((prev) => ({
                                ...prev,
                                sort: event.target.value as ListingSort,
                            }))
                        }
                        className={inputClass}
                    >
                        <option value="newest">Newest</option>
                        <option value="price_asc">Price: Low to High</option>
                        <option value="price_desc">Price: High to Low</option>
                    </select>
                </div>
            </div>

            <div
                id={advancedFiltersId}
                className={`${mobileFiltersOpen ? "grid" : "hidden"} gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-4`}
            >
                <div className="space-y-1.5 sm:col-span-2">
                    <label htmlFor="filter-college-search" className="text-sm font-medium">
                        College
                    </label>
                    <div className="flex gap-2">
                        <input
                            id="filter-college-search"
                            type="text"
                            maxLength={100}
                            value={collegeSearch}
                            onChange={(event) => setCollegeSearch(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                    event.preventDefault();
                                    handleCollegeSearch();
                                }
                            }}
                            placeholder="Search colleges..."
                            aria-label="Search colleges"
                            className={inputClass}
                        />
                        <Button
                            type="button"
                            variant="outline"
                            onClick={handleCollegeSearch}
                        >
                            Find
                        </Button>
                    </div>
                    <select
                        id="filter-college"
                        aria-label="Select college"
                        value={draft.collegeId}
                        disabled={collegesLoading}
                        onChange={(event) =>
                            setDraft((prev) => ({
                                ...prev,
                                collegeId: event.target.value,
                            }))
                        }
                        className={inputClass}
                    >
                        <option value="">
                            {collegesLoading ? "Loading colleges..." : "All colleges"}
                        </option>
                        {draft.collegeId &&
                            !colleges.some((college) => college.id === draft.collegeId) && (
                                <option value={draft.collegeId}>
                                    Selected college ({draft.collegeId.slice(0, 8)}...)
                                </option>
                            )}
                        {colleges.map((college) => (
                            <option key={college.id} value={college.id}>
                                {college.name}
                            </option>
                        ))}
                    </select>
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <button
                            type="button"
                            disabled={collegePage === 1 || collegesLoading}
                            onClick={() => setCollegePage((page) => page - 1)}
                            className="disabled:opacity-40 hover:underline"
                        >
                            Prev colleges
                        </button>
                        <span>Page {collegePage}</span>
                        <button
                            type="button"
                            disabled={!collegeHasNext || collegesLoading || collegePage >= 1000}
                            onClick={() => setCollegePage((page) => page + 1)}
                            className="disabled:opacity-40 hover:underline"
                        >
                            Next colleges
                        </button>
                    </div>
                    {collegesError && (
                        <p role="alert" className="text-xs text-destructive">
                            {collegesError}
                        </p>
                    )}
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="filter-min-price" className="text-sm font-medium">
                        Min daily price (INR)
                    </label>
                    <input
                        id="filter-min-price"
                        type="text"
                        inputMode="decimal"
                        value={draft.minPrice}
                        onChange={(event) =>
                            setDraft((prev) => ({ ...prev, minPrice: event.target.value }))
                        }
                        placeholder="0.00"
                        className={inputClass}
                    />

                    <label htmlFor="filter-start-date" className="block pt-2 text-sm font-medium">
                        Start date
                    </label>
                    <input
                        id="filter-start-date"
                        type="date"
                        value={draft.startDate}
                        onChange={(event) =>
                            setDraft((prev) => ({
                                ...prev,
                                startDate: event.target.value,
                            }))
                        }
                        className={inputClass}
                    />
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="filter-max-price" className="text-sm font-medium">
                        Max daily price (INR)
                    </label>
                    <input
                        id="filter-max-price"
                        type="text"
                        inputMode="decimal"
                        value={draft.maxPrice}
                        onChange={(event) =>
                            setDraft((prev) => ({ ...prev, maxPrice: event.target.value }))
                        }
                        placeholder="500.00"
                        className={inputClass}
                    />

                    <label htmlFor="filter-end-date" className="block pt-2 text-sm font-medium">
                        End date
                    </label>
                    <input
                        id="filter-end-date"
                        type="date"
                        value={draft.endDate}
                        onChange={(event) =>
                            setDraft((prev) => ({
                                ...prev,
                                endDate: event.target.value,
                            }))
                        }
                        className={inputClass}
                    />
                </div>
            </div>

            {validationError && (
                <p role="alert" className="text-sm text-destructive">
                    {validationError}
                </p>
            )}

            <div
                className={`${mobileFiltersOpen ? "flex" : "hidden"} flex-wrap items-center gap-2 sm:flex`}
            >
                <Button type="submit">Apply filters</Button>
                <Button type="button" variant="outline" onClick={handleClear}>
                    Clear filters
                </Button>
            </div>
        </form>
    );
}
