import { useEffect, useId, useState } from "react";
import { Menu, Plus, X } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { useAuth } from "../features/auth/use-auth";
import { isNavItemActive, type NavDestinationKey } from "./nav-utils";
import { ProfileMenu } from "./profile-menu";
import { ThemeToggle } from "./theme-toggle";
import { Button } from "./ui/button";
import { RentLoopBrand } from "./rentloop-brand";

interface NavItem {
    key: NavDestinationKey;
    label: string;
    to: string;
}

export function AppHeader() {
    const { state, logout } = useAuth();
    const { pathname } = useLocation();
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const mobileMenuId = useId();

    const isAuthenticated = state.status === "authenticated";
    const isOnboarded = isAuthenticated && state.user.onboarded;

    const navItems: NavItem[] = [
        { key: "marketplace", label: "Marketplace", to: "/marketplace" },
    ];

    if (isAuthenticated) {
        if (isOnboarded) {
            navItems.push(
                { key: "bookings", label: "Bookings", to: "/bookings" },
                { key: "my-listings", label: "My Listings", to: "/my-listings" },
                { key: "dashboard", label: "Dashboard", to: "/dashboard" }
            );
        } else {
            navItems.push({
                key: "onboarding",
                label: "Onboarding",
                to: "/onboarding",
            });
        }
    }

    useEffect(() => {
        if (!mobileMenuOpen) {
            return;
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                setMobileMenuOpen(false);
            }
        }

        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [mobileMenuOpen]);

    function linkClass(active: boolean, mobile = false): string {
        if (mobile) {
            return active
                ? "block rounded-md bg-secondary px-3 py-2 text-sm font-medium text-foreground"
                : "block rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground";
        }

        return active
            ? "rounded-md bg-secondary px-2.5 py-1.5 text-sm font-medium text-foreground"
            : "rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground";
    }

    return (
        <header className="border-b bg-card">
            <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
                {/* Left: mobile menu toggle + wordmark + desktop nav */}
                <div className="flex min-w-0 items-center gap-2 md:gap-6">
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={
                            mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"
                        }
                        aria-expanded={mobileMenuOpen}
                        aria-controls={mobileMenuOpen ? mobileMenuId : undefined}
                        onClick={() => setMobileMenuOpen((prev) => !prev)}
                        className="shrink-0 md:hidden"
                    >
                        {mobileMenuOpen ? (
                            <X aria-hidden="true" />
                        ) : (
                            <Menu aria-hidden="true" />
                        )}
                    </Button>

                    <Link
                        to="/"
                        className="shrink-0 rounded-md text-base font-semibold tracking-tight text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:text-lg"
                    >
                        <RentLoopBrand />
                    </Link>

                    <nav
                        aria-label="Primary"
                        className="hidden items-center gap-1 md:flex"
                    >
                        {navItems.map((item) => {
                            const active = isNavItemActive(pathname, item.key);
                            return (
                                <Link
                                    key={item.key}
                                    to={item.to}
                                    aria-current={active ? "page" : undefined}
                                    className={linkClass(active)}
                                >
                                    {item.label}
                                </Link>
                            );
                        })}
                    </nav>
                </div>

                {/* Right: Create Listing + theme toggle + profile/sign-in */}
                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                    {isOnboarded && (
                        <>
                            <Link
                                to="/listings/new"
                                className="hidden h-8 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:inline-flex"
                            >
                                <Plus className="size-4 shrink-0" aria-hidden="true" />
                                <span>Create Listing</span>
                            </Link>

                            <Link
                                to="/listings/new"
                                aria-label="Create Listing"
                                title="Create Listing"
                                className="inline-flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:hidden"
                            >
                                <Plus className="size-4" aria-hidden="true" />
                            </Link>
                        </>
                    )}

                    <ThemeToggle />

                    {isAuthenticated ? (
                        <ProfileMenu user={state.user} onLogout={logout} />
                    ) : state.status === "guest" ? (
                        <Link
                            to="/login"
                            className="inline-flex h-8 shrink-0 items-center justify-center rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-3"
                        >
                            Sign in
                        </Link>
                    ) : null}
                </div>
            </div>

            {/* Collapsible mobile navigation menu */}
            {mobileMenuOpen && (
                <nav
                    id={mobileMenuId}
                    aria-label="Mobile navigation"
                    className="border-t bg-card px-3 py-2 md:hidden"
                >
                    <ul className="space-y-1">
                        {navItems.map((item) => {
                            const active = isNavItemActive(pathname, item.key);
                            return (
                                <li key={item.key}>
                                    <Link
                                        to={item.to}
                                        aria-current={active ? "page" : undefined}
                                        onClick={() => setMobileMenuOpen(false)}
                                        className={linkClass(active, true)}
                                    >
                                        {item.label}
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </nav>
            )}
        </header>
    );
}
