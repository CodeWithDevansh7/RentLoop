import { useState } from "react";
import type { FormEvent } from "react";
import {
    BookOpen,
    Calendar,
    GraduationCap,
    Lock,
    Phone,
    ShieldCheck,
} from "lucide-react";

import { AppHeader } from "@/components/app-header";
import { CollegeSelector } from "@/components/college-selector";
import { getUserInitials } from "@/components/nav-utils";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/features/auth/auth-client";
import { useAuth } from "@/features/auth/use-auth";
import {
    PROFILE_LIMITS,
    computeProfilePatch,
    createInitialProfileFormState,
    hasProfileChanges,
    validateProfileForm,
    type ProfileFormState,
} from "@/features/profile/profile-utils";

export default function ProfilePage() {
    const { state, updateMyProfile } = useAuth();
    const user = state.status === "authenticated" ? state.user : null;

    const [form, setForm] = useState<ProfileFormState | null>(() =>
        user ? createInitialProfileFormState(user) : null
    );
    const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [collegeError, setCollegeError] = useState("");
    const [success, setSuccess] = useState("");

    if (!user || !form) {
        return null;
    }

    const currentUser = user;
    const currentForm = form;
    const patch = computeProfilePatch(currentUser, currentForm);
    const dirty = hasProfileChanges(patch);

    const showAvatarImage =
        Boolean(currentUser.avatarUrl) &&
        currentUser.avatarUrl !== failedAvatarUrl;

    const inputClass =
        "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50";

    const readOnlyClass =
        "flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/50 px-3 text-sm text-muted-foreground";

    function updateField<K extends keyof ProfileFormState>(
        key: K,
        value: ProfileFormState[K]
    ) {
        setError("");
        setSuccess("");
        if (key === "collegeId" || key === "collegeName" || key === "customCollege") {
            setCollegeError("");
        }
        setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
    }

    function handleReset() {
        setForm(createInitialProfileFormState(currentUser));
        setError("");
        setCollegeError("");
        setSuccess("");
    }

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving) {
            return;
        }

        setError("");
        setCollegeError("");
        setSuccess("");

        const validationError = validateProfileForm(
            currentForm,
            currentUser.onboarded
        );
        if (validationError) {
            if (validationError.toLowerCase().includes("college")) {
                setCollegeError(validationError);
            } else {
                setError(validationError);
            }
            return;
        }

        const nextPatch = computeProfilePatch(currentUser, currentForm);
        if (!hasProfileChanges(nextPatch)) {
            setSuccess("No changes to save.");
            return;
        }

        setSaving(true);
        try {
            const updated = await updateMyProfile(nextPatch);
            setForm(createInitialProfileFormState(updated));
            setSuccess("Profile updated.");
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : "Unable to update profile. Please try again."
            );
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="min-h-screen bg-background">
            <AppHeader />

            <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
                <header className="space-y-1">
                    <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                        Profile settings
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Manage your campus details and optional contact information.
                    </p>
                </header>

                <div className="grid gap-6 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)] lg:items-start">
                    {/* Left column: compact identity card */}
                    <aside className="profile-identity-surface space-y-5 rounded-xl border bg-card p-5 lg:sticky lg:top-6">
                        <div className="flex flex-col items-start gap-4">
                            <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-primary/20 bg-secondary text-lg font-semibold text-secondary-foreground">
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

                            <div className="min-w-0 space-y-1">
                                <p className="break-words text-lg font-semibold tracking-tight text-foreground">
                                    {currentUser.name}
                                </p>
                                {currentUser.college && (
                                    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                                        <GraduationCap
                                            className="mt-0.5 size-3.5 shrink-0"
                                            aria-hidden="true"
                                        />
                                        <span className="break-words">
                                            {currentUser.college.name}
                                        </span>
                                    </p>
                                )}
                            </div>

                            <span className="inline-flex items-center gap-1.5 rounded-full border bg-background/80 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                                <span
                                    aria-hidden="true"
                                    className="size-1.5 rounded-full bg-status-active"
                                />
                                Connected with Google
                            </span>
                        </div>

                        <div className="border-t pt-4">
                            <div className="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                                <ShieldCheck
                                    className="mt-0.5 size-4 shrink-0 text-link"
                                    aria-hidden="true"
                                />
                                <p>
                                    Your email and phone number stay private by
                                    default. Contact details are only shared for
                                    bookings where you choose to share them.
                                </p>
                            </div>
                        </div>
                    </aside>

                    {/* Right column: section-divided settings form */}
                    <form
                        onSubmit={handleSubmit}
                        className="overflow-hidden rounded-xl border bg-card"
                        noValidate
                    >
                        {/* Account information (read-only Google identity) */}
                        <section className="space-y-4 p-5 sm:p-6">
                            <div className="space-y-1">
                                <h2 className="text-base font-semibold tracking-tight text-foreground">
                                    Account information
                                </h2>
                                <p className="text-xs text-muted-foreground">
                                    Managed by your Google account and read-only in RentLoop.
                                </p>
                            </div>

                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                    <span className="block text-sm font-medium text-foreground">
                                        Full name
                                    </span>
                                    <div className={readOnlyClass}>
                                        <span className="truncate">
                                            {currentUser.name}
                                        </span>
                                        <Lock
                                            className="size-3.5 shrink-0 opacity-60"
                                            aria-hidden="true"
                                        />
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <span className="block text-sm font-medium text-foreground">
                                        Email address
                                    </span>
                                    <div className={readOnlyClass}>
                                        <span className="truncate">
                                            {currentUser.email}
                                        </span>
                                        <Lock
                                            className="size-3.5 shrink-0 opacity-60"
                                            aria-hidden="true"
                                        />
                                    </div>
                                </div>
                            </div>
                        </section>

                        <hr className="border-border" />

                        {/* Academic information */}
                        <section className="space-y-4 p-5 sm:p-6">
                            <div className="space-y-1">
                                <h2 className="text-base font-semibold tracking-tight text-foreground">
                                    Academic information
                                </h2>
                                <p className="text-xs text-muted-foreground">
                                    Updating your college only applies to future activity and does not change previous listings.
                                </p>
                            </div>

                            <CollegeSelector
                                id="profile-college"
                                label="College"
                                required={currentUser.onboarded}
                                disabled={saving}
                                collegeId={currentForm.collegeId}
                                collegeName={currentForm.collegeName}
                                customCollege={currentForm.customCollege}
                                selectedCollege={currentUser.college}
                                error={collegeError}
                                onSelectCollege={(college) => {
                                    setError("");
                                    setSuccess("");
                                    setCollegeError("");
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
                                    setError("");
                                    setSuccess("");
                                    setCollegeError("");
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
                                        htmlFor="profile-department"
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
                                            id="profile-department"
                                            type="text"
                                            maxLength={PROFILE_LIMITS.DEPARTMENT}
                                            disabled={saving}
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
                                        htmlFor="profile-grad-year"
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
                                            id="profile-grad-year"
                                            type="number"
                                            min={PROFILE_LIMITS.GRAD_YEAR_MIN}
                                            max={PROFILE_LIMITS.GRAD_YEAR_MAX}
                                            disabled={saving}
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
                        </section>

                        <hr className="border-border" />

                        {/* Personal information */}
                        <section className="space-y-4 p-5 sm:p-6">
                            <div className="space-y-1">
                                <h2 className="text-base font-semibold tracking-tight text-foreground">
                                    Personal information
                                </h2>
                                <p className="text-xs text-muted-foreground">
                                    Optional details to help peers coordinate exchanges smoothly.
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="profile-phone"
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
                                        id="profile-phone"
                                        type="tel"
                                        disabled={saving}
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
                                    Include your country code (for example +919876543210). Changing your number here will not update contact details already shared on existing bookings.
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <label
                                    htmlFor="profile-bio"
                                    className="text-sm font-medium text-foreground"
                                >
                                    Bio{" "}
                                    <span className="font-normal text-muted-foreground">
                                        (optional)
                                    </span>
                                </label>
                                <textarea
                                    id="profile-bio"
                                    rows={3}
                                    maxLength={PROFILE_LIMITS.BIO}
                                    disabled={saving}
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
                        </section>

                        {/* Feedback + aligned action bar */}
                        <div className="flex flex-col gap-3 border-t bg-muted/25 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                            <div className="min-h-5 text-sm">
                                {error && (
                                    <p role="alert" className="text-destructive">
                                        {error}
                                    </p>
                                )}
                                {success && (
                                    <p
                                        role="status"
                                        className="text-emerald-700 dark:text-emerald-400"
                                    >
                                        {success}
                                    </p>
                                )}
                            </div>

                            <div className="flex items-center justify-end gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={saving || !dirty}
                                    onClick={handleReset}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    type="submit"
                                    disabled={saving || !dirty}
                                >
                                    {saving ? "Saving..." : "Save changes"}
                                </Button>
                            </div>
                        </div>
                    </form>
                </div>
            </main>
        </div>
    );
}
