import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    GraduationCap,
    Loader2,
    Search,
    X,
} from "lucide-react";

import type { College } from "@/features/auth/auth.types";
import { getColleges } from "@/features/listings/listings-api";
import { PROFILE_LIMITS } from "@/features/profile/profile-utils";

const PAGE_LIMIT = 20;
const MAX_PAGE = 1000;
const SEARCH_DEBOUNCE_MS = 250;

export interface CollegeSelectorProps {
    id: string;
    label?: string;
    required?: boolean;
    disabled?: boolean;
    collegeId: string;
    collegeName: string;
    customCollege: boolean;
    /** Currently saved college (so it remains labelled even if not on page 1). */
    selectedCollege?: College | null;
    onSelectCollege: (college: College) => void;
    onClearSelection: () => void;
    onCollegeNameChange: (name: string) => void;
    onToggleCustomCollege: (nextCustom: boolean) => void;
    error?: string;
    helperText?: string;
}

interface FetchState {
    key: string;
    colleges: College[];
    hasNext: boolean;
    error: string;
}

export function CollegeSelector({
    id,
    label = "College",
    required = false,
    disabled = false,
    collegeId,
    collegeName,
    customCollege,
    selectedCollege = null,
    onSelectCollege,
    onClearSelection,
    onCollegeNameChange,
    onToggleCustomCollege,
    error,
    helperText,
}: CollegeSelectorProps) {
    const listboxId = useId();
    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const requestSeqRef = useRef(0);

    const [open, setOpen] = useState(false);
    const [searchInput, setSearchInput] = useState("");
    const [debouncedQuery, setDebouncedQuery] = useState("");
    const [page, setPage] = useState(1);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [cachedSelected, setCachedSelected] = useState<College | null>(
        selectedCollege
    );
    const [retryTick, setRetryTick] = useState(0);

    const queryKey = `${debouncedQuery}|${page}|${retryTick}`;
    const [fetchState, setFetchState] = useState<FetchState>({
        key: "",
        colleges: [],
        hasNext: false,
        error: "",
    });

    const isCurrentLoaded = fetchState.key === queryKey;
    const colleges = isCurrentLoaded ? fetchState.colleges : [];
    const hasNext = isCurrentLoaded ? fetchState.hasNext : false;
    const searchError = isCurrentLoaded ? fetchState.error : "";
    const loading = open && !customCollege && !isCurrentLoaded;

    const displayedCollege =
        collegeId && cachedSelected?.id === collegeId
            ? cachedSelected
            : collegeId && selectedCollege?.id === collegeId
                ? selectedCollege
                : null;

    // Debounce search query before querying the paginated API.
    useEffect(() => {
        if (!open || customCollege) {
            return;
        }

        const timer = window.setTimeout(() => {
            setDebouncedQuery(searchInput.trim());
            setPage(1);
            setActiveIndex(-1);
        }, SEARCH_DEBOUNCE_MS);

        return () => window.clearTimeout(timer);
    }, [searchInput, open, customCollege]);

    // Fetch colleges lazily when the popover is opened with stale-response cancellation.
    useEffect(() => {
        if (!open || customCollege) {
            return;
        }

        const controller = new AbortController();
        const currentSeq = ++requestSeqRef.current;
        const requestedKey = queryKey;

        getColleges(
            { q: debouncedQuery || undefined, page, limit: PAGE_LIMIT },
            controller.signal
        )
            .then((result) => {
                if (
                    controller.signal.aborted ||
                    requestSeqRef.current !== currentSeq
                ) {
                    return;
                }

                setFetchState({
                    key: requestedKey,
                    colleges: result.data,
                    hasNext: result.meta?.hasNext ?? false,
                    error: "",
                });
            })
            .catch(() => {
                if (
                    controller.signal.aborted ||
                    requestSeqRef.current !== currentSeq
                ) {
                    return;
                }

                setFetchState({
                    key: requestedKey,
                    colleges: [],
                    hasNext: false,
                    error: "Unable to load colleges.",
                });
            });

        return () => controller.abort();
    }, [open, customCollege, debouncedQuery, page, queryKey]);

    // Close popover when clicking outside.
    useEffect(() => {
        if (!open) {
            return;
        }

        function handlePointerDown(event: MouseEvent) {
            if (
                containerRef.current &&
                !containerRef.current.contains(event.target as Node)
            ) {
                setOpen(false);
                setActiveIndex(-1);
            }
        }

        document.addEventListener("mousedown", handlePointerDown);
        return () =>
            document.removeEventListener("mousedown", handlePointerDown);
    }, [open]);

    function handleChoose(college: College) {
        setCachedSelected(college);
        onSelectCollege(college);
        setOpen(false);
        setSearchInput("");
        setDebouncedQuery("");
        setPage(1);
        setActiveIndex(-1);
    }

    function handleOpen() {
        if (disabled || customCollege) {
            return;
        }
        setOpen(true);
    }

    function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (disabled || customCollege) {
            return;
        }

        if (event.key === "ArrowDown") {
            event.preventDefault();
            if (!open) {
                setOpen(true);
                setActiveIndex(0);
                return;
            }
            if (colleges.length > 0) {
                setActiveIndex((prev) =>
                    prev < colleges.length - 1 ? prev + 1 : 0
                );
            }
            return;
        }

        if (event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) {
                setOpen(true);
                return;
            }
            if (colleges.length > 0) {
                setActiveIndex((prev) =>
                    prev > 0 ? prev - 1 : colleges.length - 1
                );
            }
            return;
        }

        if (event.key === "Home" && open && colleges.length > 0) {
            event.preventDefault();
            setActiveIndex(0);
            return;
        }

        if (event.key === "End" && open && colleges.length > 0) {
            event.preventDefault();
            setActiveIndex(colleges.length - 1);
            return;
        }

        if (event.key === "Enter" && open) {
            if (activeIndex >= 0 && activeIndex < colleges.length) {
                event.preventDefault();
                handleChoose(colleges[activeIndex]);
            }
            return;
        }

        if (event.key === "Escape" && open) {
            event.preventDefault();
            setOpen(false);
            setActiveIndex(-1);
        }
    }

    const activeOptionId =
        open && activeIndex >= 0 && activeIndex < colleges.length
            ? `${listboxId}-option-${activeIndex}`
            : undefined;

    const inputValue = open ? searchInput : (displayedCollege?.name ?? "");

    const inputBaseClass =
        "h-10 w-full rounded-lg border border-input bg-background pl-9 pr-16 text-sm text-foreground placeholder:text-muted-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50";

    return (
        <div ref={containerRef} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
                <label
                    htmlFor={customCollege ? `${id}-custom` : id}
                    className="text-sm font-medium text-foreground"
                >
                    {label}
                    {required && (
                        <span className="ml-0.5 text-destructive" aria-hidden="true">
                            *
                        </span>
                    )}
                </label>

                <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                        setOpen(false);
                        setSearchInput("");
                        setDebouncedQuery("");
                        setPage(1);
                        setActiveIndex(-1);
                        onToggleCustomCollege(!customCollege);
                    }}
                    className="text-xs font-medium text-link underline-offset-4 hover:underline disabled:opacity-50"
                >
                    {customCollege
                        ? "Search directory"
                        : "Can't find your college?"}
                </button>
            </div>

            {customCollege ? (
                <div className="relative">
                    <GraduationCap
                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                    />
                    <input
                        id={`${id}-custom`}
                        type="text"
                        required={required}
                        disabled={disabled}
                        maxLength={PROFILE_LIMITS.COLLEGE_NAME}
                        value={collegeName}
                        onChange={(event) =>
                            onCollegeNameChange(event.target.value)
                        }
                        placeholder="Enter your college name"
                        aria-invalid={Boolean(error) || undefined}
                        className="h-10 w-full rounded-lg border border-input bg-background pr-3 pl-9 text-sm text-foreground placeholder:text-muted-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                </div>
            ) : (
                <div className="relative">
                    <Search
                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                    />
                    <input
                        ref={inputRef}
                        id={id}
                        type="text"
                        role="combobox"
                        aria-expanded={open}
                        aria-controls={open ? listboxId : undefined}
                        aria-activedescendant={activeOptionId}
                        aria-autocomplete="list"
                        aria-haspopup="listbox"
                        aria-required={required || undefined}
                        aria-invalid={Boolean(error) || undefined}
                        disabled={disabled}
                        autoComplete="off"
                        maxLength={100}
                        value={inputValue}
                        placeholder={
                            displayedCollege
                                ? displayedCollege.name
                                : "Search and select your college..."
                        }
                        onFocus={handleOpen}
                        onClick={handleOpen}
                        onChange={(event) => {
                            if (!open) {
                                setOpen(true);
                            }
                            setSearchInput(event.target.value);
                        }}
                        onKeyDown={handleKeyDown}
                        className={inputBaseClass}
                    />

                    <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-0.5">
                        {loading && (
                            <Loader2
                                className="size-4 animate-spin text-muted-foreground"
                                aria-hidden="true"
                            />
                        )}
                        {(open ? Boolean(searchInput) : Boolean(collegeId)) &&
                            !disabled && (
                                <button
                                    type="button"
                                    aria-label={
                                        open
                                            ? "Clear college search"
                                            : "Clear selected college"
                                    }
                                    onClick={() => {
                                        if (open && searchInput) {
                                            setSearchInput("");
                                            inputRef.current?.focus();
                                        } else {
                                            setCachedSelected(null);
                                            setSearchInput("");
                                            setDebouncedQuery("");
                                            setPage(1);
                                            onClearSelection();
                                            inputRef.current?.focus();
                                        }
                                    }}
                                    className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                >
                                    <X className="size-3.5" aria-hidden="true" />
                                </button>
                            )}
                        <button
                            type="button"
                            tabIndex={-1}
                            disabled={disabled}
                            aria-label={
                                open
                                    ? "Close college options"
                                    : "Open college options"
                            }
                            onClick={() => {
                                if (open) {
                                    setOpen(false);
                                    setActiveIndex(-1);
                                } else {
                                    setOpen(true);
                                    inputRef.current?.focus();
                                }
                            }}
                            className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                        >
                            <ChevronDown
                                className={`size-4 transition-transform ${open ? "rotate-180" : ""}`}
                                aria-hidden="true"
                            />
                        </button>
                    </div>

                    {open && (
                        <div className="absolute z-40 mt-1.5 w-full overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg">
                            {loading ? (
                                <div
                                    role="status"
                                    className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground"
                                >
                                    <Loader2
                                        className="size-4 animate-spin"
                                        aria-hidden="true"
                                    />
                                    <span>Searching colleges...</span>
                                </div>
                            ) : searchError ? (
                                <div className="flex flex-col items-center gap-2 px-3 py-5 text-center">
                                    <p
                                        role="alert"
                                        className="text-sm text-destructive"
                                    >
                                        {searchError}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setRetryTick((n) => n + 1)
                                        }
                                        className="text-xs font-medium text-link underline-offset-4 hover:underline"
                                    >
                                        Try again
                                    </button>
                                </div>
                            ) : colleges.length === 0 ? (
                                <div className="space-y-1.5 px-3 py-5 text-center text-sm text-muted-foreground">
                                    <p>No matching colleges found.</p>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setOpen(false);
                                            const seed = searchInput.trim();
                                            onToggleCustomCollege(true);
                                            if (seed) {
                                                onCollegeNameChange(seed);
                                            }
                                        }}
                                        className="text-xs font-medium text-link underline-offset-4 hover:underline"
                                    >
                                        Add it manually instead
                                    </button>
                                </div>
                            ) : (
                                <>
                                    <ul
                                        id={listboxId}
                                        role="listbox"
                                        aria-label="Colleges"
                                        className="max-h-60 overflow-y-auto py-1"
                                    >
                                        {colleges.map((college, index) => {
                                            const selected =
                                                college.id === collegeId;
                                            const active =
                                                index === activeIndex;
                                            return (
                                                <li
                                                    key={college.id}
                                                    id={`${listboxId}-option-${index}`}
                                                    role="option"
                                                    aria-selected={selected}
                                                    onMouseEnter={() =>
                                                        setActiveIndex(index)
                                                    }
                                                    onMouseDown={(event) => {
                                                        // Prevent input blur before selection runs.
                                                        event.preventDefault();
                                                        handleChoose(college);
                                                    }}
                                                    className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm transition-colors ${
                                                        active
                                                            ? "bg-muted text-foreground"
                                                            : selected
                                                                ? "bg-primary/8 text-foreground"
                                                                : "text-popover-foreground hover:bg-muted/70"
                                                    }`}
                                                >
                                                    <span className="truncate">
                                                        {college.name}
                                                    </span>
                                                    {selected && (
                                                        <Check
                                                            className="size-4 shrink-0 text-link"
                                                            aria-hidden="true"
                                                        />
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>

                                    {(page > 1 || hasNext) && (
                                        <div className="flex items-center justify-between border-t bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                                            <button
                                                type="button"
                                                disabled={page <= 1}
                                                onMouseDown={(event) =>
                                                    event.preventDefault()
                                                }
                                                onClick={() => {
                                                    setPage((p) => p - 1);
                                                    setActiveIndex(-1);
                                                }}
                                                className="inline-flex items-center gap-1 font-medium hover:text-foreground disabled:opacity-40"
                                            >
                                                <ChevronLeft
                                                    className="size-3.5"
                                                    aria-hidden="true"
                                                />
                                                Prev
                                            </button>
                                            <span className="tabular-nums">
                                                Page {page}
                                            </span>
                                            <button
                                                type="button"
                                                disabled={
                                                    !hasNext || page >= MAX_PAGE
                                                }
                                                onMouseDown={(event) =>
                                                    event.preventDefault()
                                                }
                                                onClick={() => {
                                                    setPage((p) => p + 1);
                                                    setActiveIndex(-1);
                                                }}
                                                className="inline-flex items-center gap-1 font-medium hover:text-foreground disabled:opacity-40"
                                            >
                                                Next
                                                <ChevronRight
                                                    className="size-3.5"
                                                    aria-hidden="true"
                                                />
                                            </button>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    )}
                </div>
            )}

            {helperText && !error && (
                <p className="text-xs text-muted-foreground">{helperText}</p>
            )}
            {error && (
                <p role="alert" className="text-xs text-destructive">
                    {error}
                </p>
            )}
        </div>
    );
}
