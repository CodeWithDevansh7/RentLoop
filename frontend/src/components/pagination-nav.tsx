import { Button } from "@/components/ui/button";

export interface PaginationNavProps {
    page: number;
    limit: number;
    hasNext: boolean;
    loading?: boolean;
    disabled?: boolean;
    ariaLabel?: string;
    onPageChange: (nextPage: number) => void;
}

export function PaginationNav({
    page,
    limit,
    hasNext,
    loading = false,
    disabled = false,
    ariaLabel = "Pagination",
    onPageChange,
}: PaginationNavProps) {
    const isDisabled = loading || disabled;

    return (
        <nav
            aria-label={ariaLabel}
            className="flex flex-wrap items-center justify-between gap-4 border-t pt-4 text-sm"
        >
            <span className="text-muted-foreground">
                Page {page} · Showing up to {limit} per page
            </span>

            <div className="flex items-center gap-2">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1 || isDisabled}
                    onClick={() => onPageChange(page - 1)}
                >
                    Previous
                </Button>

                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!hasNext || isDisabled || page >= 1000}
                    onClick={() => onPageChange(page + 1)}
                >
                    Next
                </Button>
            </div>
        </nav>
    );
}
