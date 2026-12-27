import {
    useState,
} from "react";

import { Link } from "react-router-dom";

import {
    useAuth,
} from "../features/auth/use-auth";

import {
    apiRequest,
} from "../features/auth/auth-client";

import type {
    User,
} from "../features/auth/auth.types";

export default function DashboardPage() {
    const { state, logout } = useAuth();

    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);

    if (state.status !== "authenticated") {
        return null;
    }

    const { user } = state;

    async function verifySession() {
        setBusy(true);

        try {
            await apiRequest<User>("/users/me");

            setMessage("Session verified successfully.");
        } catch {
            setMessage("Session verification failed.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <main className="mx-auto max-w-5xl space-y-8 px-6 py-12">
            <header className="flex items-center justify-between gap-4">
                <h1 className="text-3xl font-semibold">
                    RentLoop
                </h1>

                <div className="flex items-center gap-3">
                    <Link
                        to="/marketplace"
                        className="rounded-md border px-4 py-2 text-sm hover:bg-muted"
                    >
                        Marketplace
                    </Link>

                    <Link
                        to="/bookings"
                        className="rounded-md border px-4 py-2 text-sm hover:bg-muted"
                    >
                        Bookings
                    </Link>

                    <Link
                        to="/my-listings"
                        className="rounded-md border px-4 py-2 text-sm hover:bg-muted"
                    >
                        My Listings
                    </Link>

                    <Link
                        to="/listings/new"
                        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                    >
                        Create Listing
                    </Link>

                    <button
                        onClick={() => void logout()}
                        className="rounded-md border px-4 py-2"
                    >
                        Logout
                    </button>
                </div>
            </header>

            <section className="space-y-4 rounded-xl border bg-card p-6">
                <div className="flex items-center gap-4">
                    <div className="grid size-14 place-items-center rounded-full bg-muted text-xl font-medium">
                        {user.name.charAt(0).toUpperCase()}
                    </div>

                    <div>
                        <h2 className="text-xl font-semibold">
                            {user.name}
                        </h2>

                        <p className="text-sm text-muted-foreground">
                            {user.email}
                        </p>
                    </div>
                </div>

                <p>
                    College: {user.college?.name}
                </p>

                <p className="text-sm text-green-600">
                    Authenticated and onboarding completed
                </p>

                <button
                    onClick={() => void verifySession()}
                    disabled={busy}
                    className="rounded-md bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50"
                >
                    {busy ? "Checking..." : "Verify session"}
                </button>

                {message && (
                    <p role="status" className="text-sm">
                        {message}
                    </p>
                )}
            </section>
        </main>
    );
}