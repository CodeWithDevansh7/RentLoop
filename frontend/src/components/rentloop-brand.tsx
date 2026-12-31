interface RentLoopBrandProps {
    size?: "sm" | "md" | "lg";
    tone?: "default" | "light";
    className?: string;
}

const SIZE_STYLES = {
    sm: "text-lg",
    md: "text-xl",
    lg: "text-2xl",
} as const;

/**
 * Reusable two-tone RentLoop wordmark.
 * Supports light, dark and dark branded surfaces.
 */
export function RentLoopBrand({
    size = "md",
    tone = "default",
    className = "",
}: RentLoopBrandProps) {
    return (
        <span
            className={`inline-flex items-center whitespace-nowrap font-bold tracking-tight leading-none ${SIZE_STYLES[size]} ${
                tone === "light" ? "text-white" : "text-foreground"
            } ${className}`.trim()}
        >
            Rent<span
                className={
                    tone === "light"
                        ? "text-indigo-300"
                        : "text-link"
                }
            >Loop</span>
        </span>
    );
}