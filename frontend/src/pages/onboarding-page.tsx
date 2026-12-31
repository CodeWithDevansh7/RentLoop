import { useState } from "react";
import type { FormEvent } from "react";
import {
    ArrowLeftRight,
    BookOpen,
    Calendar,
    Compass,
    LogOut,
    Phone,
    ShieldCheck,
} from "lucide-react";

import { CollegeSelector } from "@/components/college-selector";
import { getUserInitials } from "@/components/nav-utils";
import { RentLoopBrand } from "@/components/rentloop-brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { useAuth } from "@/features/auth/use-auth";
import {
    PROFILE_LIMITS,
    computeProfilePatch,
    createInitialProfileFormState,
    validateProfileForm,
    type ProfileFormState,
} from "@/features/profile/profile-utils";

const ONBOARDING_BENEFITS = [
    {
        icon: Compass,
        title: "Discover campus resources",
        description:
            "Find calculators, lab gear, cameras, and essentials listed by peers at your college.",
    },
    {
        icon: ArrowLeftRight,
        title: "Borrow or lend everyday items",
        description:
            "Set clear daily pricing, availability dates, and pickup spots that fit your schedule.",
    },
    {
        icon: ShieldCheck,
        title: "Securely verify exchanges",
        description:
            "Confirm every handover and return in person with one-time verification codes.",
    },
] as const;

export default function OnboardingPage() {
    const { state, updateMyProfile, logout } = useAuth();
    const user = state.status === "authenticated" ? state.user : null;

    const [form, setForm] = useState<ProfileFormState | null>(() =>
        user ? createInitialProfileFormState(user) : null
    );
    const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");
    const [collegeError, setCollegeError] = useState("");

    if (!user || !form) {
        return null;
    }

    const currentUser = user;
    const currentForm = form;
    const showAvatarImage =
        Boolean(currentUser.avatarUrl) &&
        currentUser.avatarUrl !== failedAvatarUrl;

    function updateField<K extends keyof ProfileFormState>(
        key: K,
        value: ProfileFormState[K]
    ) {
        setError("");
        if (key === "collegeId" || key === "collegeName" || key === "customCollege") {
            setCollegeError("");
        }
        setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
    }

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitting) return;

        setError("");
        setCollegeError("");

        const validationError = validateProfileForm(currentForm, true);
        if (validationError) {
            if (validationError.toLowerCase().includes("college")) {
                setCollegeError(validationError);
            } else {
                setError(validationError);
            }
            return;
        }

        const payload = computeProfilePatch(currentUser, currentForm);

        setSubmitting(true);
        try {
            await updateMyProfile(payload);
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

    const inputClass =
        "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50";

    return (
        <div className="min-h-screen bg-background lg:grid lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
            {/* Desktop left brand panel */}
            <aside className="auth-grid-surface relative hidden flex-col justify-between overflow-hidden border-r border-white/10 p-10 text-zinc-100 lg:flex xl:p-14">
                <div className="relative z-10">
                    <RentLoopBrand size="md" tone="light" />
                </div>

                <div className="relative z-10 max-w-md space-y-8">
                    <div className="space-y-4">
                        <h1 className="text-4xl font-semibold tracking-tight text-white xl:text-[2.75rem] xl:leading-[1.12]">
                            Your campus.
                            <br />
                            More possibilities.
                        </h1>
                        <p className="text-sm leading-relaxed text-zinc-300 xl:text-base">
                            A trusted peer-to-peer rental marketplace built for
                            college communities. Share what you own, borrow what
                            you need, and keep every exchange accountable.
                        </p>
                    </div>

                    <ul className="space-y-5">
                        {ONBOARDING_BENEFITS.map((benefit) => {
                            const Icon = benefit.icon;
                            return (
                                <li
                                    key={benefit.title}
                                    className="flex items-start gap-3.5"
                                >
                                    <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-indigo-400/25 bg-indigo-500/15 text-indigo-300">
                                        <Icon
                                            className="size-4"
                                            aria-hidden="true"
                                        />
                                    </span>
                                    <div className="space-y-0.5">
                                        <p className="text-sm font-medium text-white">
                                            {benefit.title}
                                        </p>
                                        <p className="text-xs leading-relaxed text-zinc-400">
                                            {benefit.description}
                                        </p>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </div>

                <p className="relative z-10 text-xs text-zinc-500">
                    RentLoop · Campus Peer-to-Peer Rentals
                </p>
            </aside>

            {/* Right form panel (form-first on mobile) */}
            <div className="flex min-h-screen flex-col bg-background">
                <header className="flex items-center justify-between px-4 py-3 sm:px-6 lg:justify-end">
                    <div className="lg:hidden">
                        <RentLoopBrand size="sm" />
                    </div>
                    <ThemeToggle />
                </header>

                <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pt-2 pb-10 sm:px-6 lg:max-w-lg lg:px-10">
                    <div className="space-y-6">
                        <div className="space-y-1.5">
                            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                                Complete your profile
                            </h2>
                            <p className="text-sm text-muted-foreground">
                                Select your college to get started. Everything
                                else is optional and can be updated anytime.
                            </p>
                        </div>

                        {/* Connected Google identity */}
                        <div className="flex items-center gap-3 rounded-xl border bg-card px-3.5 py-3">
                            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-secondary text-sm font-medium text-secondary-foreground">
                                {showAvatarImage && currentUser.avatarUrl ? (
                                    <img
                                        src={currentUser.avatarUrl}
                                        alt={currentUser.name}
                                        referrerPolicy="no-referrer"
                                        onError={() =>
                                            setFailedAvatarUrl(
                                                currentUser.avatarUrl
                                            )
                                        }
                                        className="size-full object-cover"
                                    />
                                ) : (
                                    <span aria-hidden="true">
                                        {getUserInitials(currentUser.name)}
                                    </span>
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-foreground">
                                    {currentUser.name}
                                </p>
                                <p className="truncate text-xs text-muted-foreground">
                                    {currentUser.email}
                                </p>
                            </div>
                            <span className="shrink-0 rounded-full border bg-muted/60 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                Google
                            </span>
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                            <CollegeSelector
                                id="onboarding-college"
                                label="College"
                                required
                                disabled={submitting}
                                collegeId={currentForm.collegeId}
                                collegeName={currentForm.collegeName}
                                customCollege={currentForm.customCollege}
                                selectedCollege={currentUser.college}
                                error={collegeError}
                                onSelectCollege={(college) => {
                                    setCollegeError("");
                                    setError("");
                                    setForm((prev) =>
                                        prev
                                            ? {
                                                ...prev,
                                                collegeId: college.id,
                                                collegeName: "",
                                            }
                                            : prev
                                    );
                                }}
                                onClearSelection={() =>
                                    updateField("collegeId", "")
                                }
                                onCollegeNameChange={(name) =>
                                    updateField("collegeName", name)
                                }
                                onToggleCustomCollege={(nextCustom) => {
                                    setCollegeError("");
                                    setError("");
                                    setForm((prev) =>
                                        prev
                                            ? {
                                                ...prev,
                                                customCollege: nextCustom,
                                            }
                                            : prev
                                    );
                                }}
                            />

                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                    <label
                                        htmlFor="onboarding-department"
                                        className="text-sm font-medium text-foreground"
                                    >
                                        Department{" "}
                                        <span className="font-normal text-muted-foreground">
                                            (optional)
                                        </span>
                                    </label>
                                    <div className="relative">
                                        <BookOpen
                                            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                                            aria-hidden="true"
                                        />
                                        <input
                                            id="onboarding-department"
                                            type="text"
                                            maxLength={PROFILE_LIMITS.DEPARTMENT}
                                            disabled={submitting}
                                            value={currentForm.department}
                                            onChange={(event) =>
                                                updateField(
                                                    "department",
                                                    event.target.value
                                                )
                                            }
                                            placeholder="e.g. Computer Science"
                                            className={`${inputClass} pl-9`}
                                        />
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <label
                                        htmlFor="onboarding-grad-year"
                                        className="text-sm font-medium text-foreground"
                                    >
                                        Graduation year{" "}
                                        <span className="font-normal text-muted-foreground">
                                            (optional)
                                        </span>
                                    </label>
                                    <div className="relative">
                                        <Calendar
                                            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                                            aria-hidden="true"
                                        />
                                        <input
                                            id="onboarding-grad-year"
                                            type="number"
                                            min={PROFILE_LIMITS.GRAD_YEAR_MIN}
                                            max={PROFILE_LIMITS.GRAD_YEAR_MAX}
                                            disabled={submitting}
                                            value={currentForm.graduationYear}
                                            onChange={(event) =>
                                                updateField(
                                                    "graduationYear",
                                                    event.target.value
                                                )
                                            }
                                            placeholder="e.g. 2027"
                                            className={`${inputClass} pl-9`}
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="onboarding-phone"
                                    className="text-sm font-medium text-foreground"
                                >
                                    Phone number{" "}
                                    <span className="font-normal text-muted-foreground">
                                        (optional)
                                    </span>
                                </label>
                                <div className="relative">
                                    <Phone
                                        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                                        aria-hidden="true"
                                    />
                                    <input
                                        id="onboarding-phone"
                                        type="tel"
                                        disabled={submitting}
                                        value={currentForm.phone}
                                        onChange={(event) =>
                                            updateField(
                                                "phone",
                                                event.target.value
                                            )
                                        }
                                        placeholder="+919876543210"
                                        className={`${inputClass} pl-9`}
                                    />
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    Private by default. Only shared for bookings
                                    where you choose to share it.
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="onboarding-bio"
                                    className="text-sm font-medium text-foreground"
                                >
                                    Bio{" "}
                                    <span className="font-normal text-muted-foreground">
                                        (optional)
                                    </span>
                                </label>
                                <textarea
                                    id="onboarding-bio"
                                    rows={3}
                                    maxLength={PROFILE_LIMITS.BIO}
                                    disabled={submitting}
                                    value={currentForm.bio}
                                    onChange={(event) =>
                                        updateField("bio", event.target.value)
                                    }
                                    placeholder="A short note about yourself."
                                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50"
                                />
                                <p className="text-right text-xs tabular-nums text-muted-foreground">
                                    {currentForm.bio.trim().length}/
                                    {PROFILE_LIMITS.BIO}
                                </p>
                            </div>

                            {error && (
                                <p
                                    role="alert"
                                    className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                                >
                                    {error}
                                </p>
                            )}

                            <Button
                                type="submit"
                                size="lg"
                                disabled={submitting}
                                className="h-10 w-full rounded-lg font-medium"
                            >
                                {submitting ? "Saving..." : "Complete profile"}
                            </Button>
                        </form>

                        <div className="flex items-center justify-between border-t pt-4">
                            <p className="text-xs text-muted-foreground">
                                Signed in as the wrong account?
                            </p>
                            <button
                                type="button"
                                disabled={submitting}
                                onClick={() => void logout()}
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                            >
                                <LogOut
                                    className="size-3.5"
                                    aria-hidden="true"
                                />
                                Sign out
                            </button>
                        </div>
                    </div>
                </main>
            </div>
        </div>
    );
}
