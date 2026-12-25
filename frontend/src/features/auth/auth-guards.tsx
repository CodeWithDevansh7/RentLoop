import type { ReactNode } from "react";

import {
    Navigate,
    Outlet,
} from "react-router-dom";

import { useAuth } from "./use-auth";

export function AuthBoundary({
    children,
}: {
    children: ReactNode;
}) {
    const { state, restore, logout } = useAuth();

    if (state.status === "loading") {
        return (
            <main className="grid min-h-screen place-items-center">
                <p className="text-muted-foreground">
                    Loading RentLoop...
                </p>
            </main>
        );
    }

    if (state.status === "error") {
        return (
            <main className="grid min-h-screen place-items-center">
                <div className="space-y-4 text-center">
                    <p role="alert">{state.message}</p>

                    <button
                        className="rounded-md bg-primary px-4 py-2 text-primary-foreground"
                        onClick={() => void (
                            state.operation === "logout"
                                ? logout()
                                : restore()
                        )}
                    >
                        Retry
                    </button>
                </div>
            </main>
        );
    }

    return <>{children}</>;
}

export function RequireGuest() {
    const { state } = useAuth();

    if (state.status === "authenticated") {
        return (
            <Navigate
                to={
                    state.user.onboarded
                        ? "/dashboard"
                        : "/onboarding"
                }
                replace
            />
        );
    }

    return <Outlet />;
}

export function RequireAuthentication() {
    const { state } = useAuth();

    if (state.status !== "authenticated") {
        return <Navigate to="/login" replace />;
    }

    return <Outlet />;
}

export function RequireOnboarding() {
    const { state } = useAuth();

    if (state.status !== "authenticated") {
        return <Navigate to="/login" replace />;
    }

    if (!state.user.onboarded) {
        return <Navigate to="/onboarding" replace />;
    }

    return <Outlet />;
}

export function RequireIncompleteOnboarding() {
    const { state } = useAuth();

    if (state.status !== "authenticated") {
        return <Navigate to="/login" replace />;
    }

    if (state.user.onboarded) {
        return <Navigate to="/dashboard" replace />;
    }

    return <Outlet />;
}