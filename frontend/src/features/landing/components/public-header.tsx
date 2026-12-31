import { Link } from "react-router-dom";

import { ThemeToggle } from "@/components/theme-toggle";
import { useAuth } from "@/features/auth/use-auth";
import { RentLoopBrand } from "@/components/rentloop-brand";

export function PublicHeader() {
    const { state } = useAuth();
    const isAuthenticated = state.status === "authenticated";
    const isOnboarded = isAuthenticated && state.user.onboarded;

    return (
        <header className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm">
            <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
                <div className="flex min-w-0 items-center gap-6">
                    <Link
                        to="/"
                        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                        className="shrink-0 rounded-md text-lg font-semibold tracking-tight text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                        <RentLoopBrand />
                    </Link>

                    <nav
                        aria-label="Public navigation"
                        className="hidden items-center gap-1 sm:flex"
                    >
                        <Link
                            to="/marketplace"
                            className="rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                            Marketplace
                        </Link>
                        <a
                            href="#how-it-works"
                            className="rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                            How it works
                        </a>
                    </nav>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                    <ThemeToggle />

                    {state.status === "loading" ? null : isAuthenticated ? (
                        <Link
                            to={isOnboarded ? "/dashboard" : "/onboarding"}
                            className="inline-flex h-8 shrink-0 items-center justify-center rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                            {isOnboarded ? "Dashboard" : "Onboarding"}
                        </Link>
                    ) : (
                        <Link
                            to="/login"
                            className="inline-flex h-8 shrink-0 items-center justify-center rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                            Sign in
                        </Link>
                    )}
                </div>
            </div>
        </header>
    );
}
