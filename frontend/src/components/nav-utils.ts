export type NavDestinationKey =
    | "marketplace"
    | "bookings"
    | "my-listings"
    | "dashboard"
    | "onboarding";

function normalizePathname(pathname: string): string {
    if (pathname.length > 1 && pathname.endsWith("/")) {
        return pathname.slice(0, -1);
    }

    return pathname || "/";
}

/**
 * Determines whether a primary navigation item should appear active for the current path.
 */
export function isNavItemActive(
    pathname: string,
    key: NavDestinationKey
): boolean {
    const path = normalizePathname(pathname);

    switch (key) {
        case "marketplace":
            return (
                path === "/marketplace" ||
                path.startsWith("/marketplace/") ||
                (path.startsWith("/listings/") &&
                    path !== "/listings/new" &&
                    !path.endsWith("/edit"))
            );
        case "bookings":
            return path === "/bookings" || path.startsWith("/bookings/");
        case "my-listings":
            return (
                path === "/my-listings" ||
                path.startsWith("/my-listings/") ||
                path === "/listings/new" ||
                /^\/listings\/[^/]+\/edit$/.test(path)
            );
        case "dashboard":
            return path === "/dashboard" || path.startsWith("/dashboard/");
        case "onboarding":
            return path === "/onboarding" || path.startsWith("/onboarding/");
    }
}

export function getUserInitials(name: string): string {
    const parts = name
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    if (parts.length === 0) {
        return "U";
    }

    if (parts.length === 1) {
        return parts[0].charAt(0).toUpperCase();
    }

    return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}
