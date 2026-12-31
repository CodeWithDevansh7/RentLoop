import { Link, useSearchParams } from "react-router-dom";

import { RentLoopBrand } from "@/components/rentloop-brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { loginWithGoogle } from "../features/auth/auth-client";

export default function LoginPage() {
    const [searchParams] = useSearchParams();
    const oauthFailed = searchParams.get("error") === "oauth_failed";

    return (
        <div className="min-h-screen bg-background">
            <div className="flex justify-end px-4 py-3 sm:px-6">
                <ThemeToggle />
            </div>

            <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-md items-center px-4 pb-12">
                <section className="w-full space-y-6 rounded-xl border bg-card p-6 sm:p-8">
                    <div className="space-y-3">
                        <RentLoopBrand size="md" />
                        <div className="space-y-1.5">
                            <h1 className="text-2xl font-semibold tracking-tight">
                                Welcome back
                            </h1>
                            <p className="text-sm text-muted-foreground">
                                Borrow, lend, and share everyday items within your college community.
                            </p>
                        </div>
                    </div>

                    {oauthFailed && (
                        <p
                            role="alert"
                            className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
                        >
                            Google sign-in failed. Please try again.
                        </p>
                    )}

                    <div className="space-y-3">
                        <Button
                            type="button"
                            size="lg"
                            className="w-full"
                            onClick={loginWithGoogle}
                        >
                            Continue with Google
                        </Button>

                        <Link
                            to="/marketplace"
                            className="inline-flex h-9 w-full items-center justify-center rounded-md border px-4 text-sm font-medium transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                            Browse marketplace as guest
                        </Link>
                    </div>
                </section>
            </main>
        </div>
    );
}
