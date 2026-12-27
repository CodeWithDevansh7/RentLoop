import { Link } from "react-router-dom";

import { useAuth } from "../features/auth/use-auth";
import { Button } from "./ui/button";

export function AppHeader() {
    const { state, logout } = useAuth();

    return (
        <header className="border-b bg-card">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <Link
                        to="/marketplace"
                        className="text-lg font-semibold tracking-tight text-foreground"
                    >
                        RentLoop
                    </Link>

                    <nav aria-label="Primary" className="flex flex-wrap items-center gap-4 text-sm">
                        <Link
                            to="/marketplace"
                            className="text-muted-foreground hover:text-foreground"
                        >
                            Marketplace
                        </Link>

                        {state.status === "authenticated" && (
                            <>
                                {state.user.onboarded && (
                                    <>
                                        <Link
                                            to="/bookings"
                                            className="text-muted-foreground hover:text-foreground"
                                        >
                                            Bookings
                                        </Link>

                                        <Link
                                            to="/my-listings"
                                            className="text-muted-foreground hover:text-foreground"
                                        >
                                            My Listings
                                        </Link>

                                        <Link
                                            to="/listings/new"
                                            className="text-muted-foreground hover:text-foreground"
                                        >
                                            Create Listing
                                        </Link>
                                    </>
                                )}

                                <Link
                                    to={state.user.onboarded ? "/dashboard" : "/onboarding"}
                                    className="text-muted-foreground hover:text-foreground"
                                >
                                    {state.user.onboarded ? "Dashboard" : "Onboarding"}
                                </Link>
                            </>
                        )}
                    </nav>
                </div>

                <div className="flex items-center gap-2">
                    {state.status === "authenticated" ? (
                        <>
                            <span className="hidden text-sm text-muted-foreground sm:inline">
                                {state.user.name}
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void logout()}
                            >
                                Logout
                            </Button>
                        </>
                    ) : (
                        <Link
                            to="/login"
                            className="inline-flex h-7 items-center justify-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                        >
                            Sign in
                        </Link>
                    )}
                </div>
            </div>
        </header>
    );
}
