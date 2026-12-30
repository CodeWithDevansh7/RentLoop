import {
    useState,
} from "react";

import { AppHeader } from "../components/app-header";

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
    const { state } = useAuth();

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
        <div className="min-h-screen bg-background">
            <AppHeader />

            <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6 sm:py-12">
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

                <p className="text-sm text-green-700 dark:text-green-400">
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
        </div>
    );
}