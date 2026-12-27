import { Link, useSearchParams } from "react-router-dom";

import {
    loginWithGoogle,
} from "../features/auth/auth-client";

export default function LoginPage() {
    const [searchParams] = useSearchParams();

    const oauthFailed =
        searchParams.get("error") === "oauth_failed";

    return (
        <main className="flex min-h-screen items-center justify-center bg-muted/30 px-4">
            <section className="w-full max-w-md space-y-6 rounded-2xl border bg-card p-8 shadow-sm">
                <div className="space-y-2">
                    <h1 className="text-3xl font-semibold tracking-tight">
                        RentLoop
                    </h1>

                    <p className="text-muted-foreground">
                        Borrow, lend and share resources with
                        your college community.
                    </p>
                </div>

                {oauthFailed && (
                    <p
                        role="alert"
                        className="rounded-md bg-destructive/10 p-3 text-sm text-destructive"
                    >
                        Google sign-in failed. Please try again.
                    </p>
                )}

                <div className="space-y-3">
                    <button
                        type="button"
                        onClick={loginWithGoogle}
                        className="w-full rounded-md bg-primary px-4 py-3 font-medium text-primary-foreground"
                    >
                        Continue with Google
                    </button>

                    <Link
                        to="/marketplace"
                        className="block w-full rounded-md border px-4 py-2.5 text-center text-sm font-medium hover:bg-muted"
                    >
                        Browse marketplace
                    </Link>
                </div>
            </section>
        </main>
    );
}