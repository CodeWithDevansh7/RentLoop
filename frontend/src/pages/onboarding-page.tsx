import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import {
    publicRequest,
    ApiError,
} from "../features/auth/auth-client";

import { useAuth } from "../features/auth/use-auth";

import type {
    College,
} from "../features/auth/auth.types";

export default function OnboardingPage() {
    const { state, updateMyProfile, logout } = useAuth();

    const [colleges, setColleges] = useState<College[]>([]);

    const [search, setSearch] = useState("");
    const [query, setQuery] = useState("");

    const [page, setPage] = useState(1);
    const [hasNext, setHasNext] = useState(false);

    const [collegeId, setCollegeId] = useState("");
    const [collegeName, setCollegeName] = useState("");

    const [customCollege, setCustomCollege] = useState(false);

    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);

    const [searchError, setSearchError] = useState("");
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();

        setLoading(true);
        setSearchError("");

        const params = new URLSearchParams({
            page: String(page),
            limit: "20",
        });

        if (query) {
            params.set("q", query);
        }

        publicRequest<College[]>(
            `/colleges?${params.toString()}`,
            { signal: controller.signal }
        )
            .then((result) => {
                if (controller.signal.aborted) return;

                setColleges(result.data);
                setHasNext(result.meta?.hasNext ?? false);
            })
            .catch(() => {
                if (controller.signal.aborted) return;

                setColleges([]);
                setHasNext(false);
                setSearchError("Unable to load colleges.");
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });

        return () => controller.abort();
    }, [query, page]);

    function handleSearch(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        setCollegeId("");
        setPage(1);
        setQuery(search.trim());
    }

    async function handleSubmit(
        event: FormEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (submitting) return;

        setError("");

        const name = collegeName.trim();

        if (customCollege ? !name : !collegeId) {
            setError("Please select or enter your college.");
            return;
        }

        setSubmitting(true);

        try {
            await updateMyProfile(
                customCollege
                    ? { collegeName: name }
                    : { collegeId }
            );
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : "Unable to complete onboarding."
            );
        } finally {
            setSubmitting(false);
        }
    }

    if (state.status !== "authenticated") {
        return null;
    }

    return (
        <main className="flex min-h-screen items-center justify-center bg-muted/30 px-4 py-10">
            <section className="w-full max-w-lg space-y-6 rounded-2xl border bg-card p-8 shadow-sm">

                <div className="space-y-2">
                    <h1 className="text-2xl font-semibold">
                        Welcome, {state.user.name}
                    </h1>

                    <p className="text-muted-foreground">
                        Select your college to start using RentLoop.
                    </p>
                </div>

                {!customCollege && (
                    <form
                        onSubmit={handleSearch}
                        className="flex gap-2"
                    >
                        <input
                            value={search}
                            maxLength={100}
                            onChange={(event) =>
                                setSearch(event.target.value)
                            }
                            placeholder="Search colleges"
                            aria-label="Search colleges"
                            className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2"
                        />

                        <button
                            type="submit"
                            className="rounded-md border px-4 py-2"
                        >
                            Search
                        </button>
                    </form>
                )}

                <form
                    onSubmit={handleSubmit}
                    className="space-y-4"
                >
                    {customCollege ? (
                        <div className="space-y-2">
                            <label htmlFor="collegeName">
                                College name
                            </label>

                            <input
                                id="collegeName"
                                value={collegeName}
                                maxLength={160}
                                required
                                onChange={(event) =>
                                    setCollegeName(event.target.value)
                                }
                                className="w-full rounded-md border bg-background px-3 py-2"
                            />
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <label htmlFor="collegeId">
                                Your college
                            </label>

                            <select
                                id="collegeId"
                                value={collegeId}
                                disabled={loading || submitting}
                                required
                                onChange={(event) =>
                                    setCollegeId(event.target.value)
                                }
                                className="w-full rounded-md border bg-background px-3 py-2"
                            >
                                <option value="">
                                    {loading
                                        ? "Loading colleges..."
                                        : "Select a college"}
                                </option>

                                {colleges.map((college) => (
                                    <option
                                        key={college.id}
                                        value={college.id}
                                    >
                                        {college.name}
                                    </option>
                                ))}
                            </select>

                            {searchError && (
                                <p role="alert" className="text-sm text-destructive">
                                    {searchError}
                                </p>
                            )}

                            {!loading &&
                                !searchError &&
                                colleges.length === 0 && (
                                    <p className="text-sm text-muted-foreground">
                                        No matching colleges found.
                                    </p>
                                )}

                            <div className="flex items-center justify-between text-sm">
                                <button
                                    type="button"
                                    disabled={page === 1 || loading}
                                    onClick={() => {
                                        setCollegeId("");
                                        setPage((value) => value - 1);
                                    }}
                                    className="disabled:opacity-40"
                                >
                                    Previous
                                </button>

                                <span>Page {page}</span>

                                <button
                                    type="button"
                                    disabled={
                                        !hasNext ||
                                        loading ||
                                        page >= 1000
                                    }
                                    onClick={() => {
                                        setCollegeId("");
                                        setPage((value) => value + 1);
                                    }}
                                    className="disabled:opacity-40"
                                >
                                    Next
                                </button>
                            </div>
                        </div>
                    )}

                    <button
                        type="button"
                        disabled={submitting}
                        onClick={() => setCustomCollege((value) => !value)}
                        className="text-sm text-primary underline"
                    >
                        {customCollege
                            ? "Choose an existing college"
                            : "Can't find your college? Add it"}
                    </button>

                    {error && (
                        <p role="alert" className="text-sm text-destructive">
                            {error}
                        </p>
                    )}

                    <button
                        type="submit"
                        disabled={
                            submitting ||
                            (!customCollege && loading)
                        }
                        className="w-full rounded-md bg-primary px-4 py-3 text-primary-foreground disabled:opacity-50"
                    >
                        {submitting
                            ? "Saving..."
                            : "Complete onboarding"}
                    </button>
                </form>

                <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void logout()}
                    className="text-sm text-muted-foreground"
                >
                    Sign out
                </button>
            </section>
        </main>
    );
}