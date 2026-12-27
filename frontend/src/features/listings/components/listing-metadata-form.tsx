import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { normalizeMoneyInput } from "../listing-utils";
import type {
    Category,
    ListingCondition,
    ListingFieldsInput,
} from "../listing.types";

const CONDITION_OPTIONS: { value: ListingCondition; label: string }[] = [
    { value: "LIKE_NEW", label: "Like New" },
    { value: "GOOD", label: "Good" },
    { value: "FAIR", label: "Fair" },
    { value: "POOR", label: "Poor" },
];

export interface ListingFormState {
    title: string;
    description: string;
    categorySlug: string;
    condition: ListingCondition;
    dailyPrice: string;
    preferredPickupLocation: string;
    usageInstructions: string;
    maxRentalDays: string;
}

function createInitialListingFormState(
    initial?: Partial<ListingFieldsInput>
): ListingFormState {
    return {
        title: initial?.title ?? "",
        description: initial?.description ?? "",
        categorySlug: initial?.categorySlug ?? "",
        condition: initial?.condition ?? "GOOD",
        dailyPrice: initial?.dailyPrice ?? "",
        preferredPickupLocation: initial?.preferredPickupLocation ?? "",
        usageInstructions: initial?.usageInstructions ?? "",
        maxRentalDays: String(initial?.maxRentalDays ?? 30),
    };
}

interface ListingMetadataFormProps {
    categories: Category[];
    categoriesLoading: boolean;
    categoriesError: string;
    initialValues?: Partial<ListingFieldsInput>;
    submitLabel: string;
    submittingLabel: string;
    submitting: boolean;
    disabled?: boolean;
    extraFields?: ReactNode;
    belowFields?: ReactNode;
    onSubmit: (values: ListingFieldsInput) => void | Promise<void>;
}

export function ListingMetadataForm({
    categories,
    categoriesLoading,
    categoriesError,
    initialValues,
    submitLabel,
    submittingLabel,
    submitting,
    disabled = false,
    extraFields,
    belowFields,
    onSubmit,
}: ListingMetadataFormProps) {
    const [form, setForm] = useState<ListingFormState>(() =>
        createInitialListingFormState(initialValues)
    );
    const [validationError, setValidationError] = useState("");

    const inputClass =
        "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50";

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setValidationError("");

        const title = form.title.trim();
        if (!title || title.length > 120) {
            setValidationError("Title must be between 1 and 120 characters.");
            return;
        }

        const description = form.description.trim();
        if (!description || description.length > 2000) {
            setValidationError("Description must be between 1 and 2000 characters.");
            return;
        }

        if (!form.categorySlug) {
            setValidationError("Please select a category.");
            return;
        }

        const dailyPrice = normalizeMoneyInput(form.dailyPrice);
        if (!dailyPrice) {
            setValidationError(
                "Daily price must be a non-negative amount with up to 2 decimal places (e.g. 0, 35.50)."
            );
            return;
        }

        const preferredPickupLocation = form.preferredPickupLocation.trim();
        if (!preferredPickupLocation || preferredPickupLocation.length > 250) {
            setValidationError(
                "Preferred pickup location must be between 1 and 250 characters."
            );
            return;
        }

        const trimmedUsage = form.usageInstructions.trim();
        if (trimmedUsage.length > 1000) {
            setValidationError("Usage instructions must be at most 1000 characters.");
            return;
        }

        const maxDaysRaw = form.maxRentalDays.trim();
        if (!/^\d+$/.test(maxDaysRaw)) {
            setValidationError("Maximum rental duration must be an integer between 1 and 30.");
            return;
        }

        const maxRentalDays = Number(maxDaysRaw);
        if (maxRentalDays < 1 || maxRentalDays > 30) {
            setValidationError("Maximum rental duration must be between 1 and 30 days.");
            return;
        }

        void onSubmit({
            title,
            description,
            categorySlug: form.categorySlug,
            condition: form.condition,
            dailyPrice,
            preferredPickupLocation,
            usageInstructions: trimmedUsage ? trimmedUsage : null,
            maxRentalDays,
        });
    }

    const isLocked = submitting || disabled;

    return (
        <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
                <label htmlFor="listing-title" className="text-sm font-medium">
                    Title
                </label>
                <input
                    id="listing-title"
                    type="text"
                    required
                    maxLength={120}
                    disabled={isLocked}
                    value={form.title}
                    onChange={(event) =>
                        setForm((prev) => ({ ...prev, title: event.target.value }))
                    }
                    placeholder="e.g. Casio scientific calculator"
                    className={inputClass}
                />
                <p className="text-xs text-muted-foreground">
                    {form.title.trim().length}/120 characters
                </p>
            </div>

            <div className="space-y-1.5">
                <label htmlFor="listing-description" className="text-sm font-medium">
                    Description
                </label>
                <textarea
                    id="listing-description"
                    required
                    rows={4}
                    maxLength={2000}
                    disabled={isLocked}
                    value={form.description}
                    onChange={(event) =>
                        setForm((prev) => ({ ...prev, description: event.target.value }))
                    }
                    placeholder="Describe the item's features, included accessories, and condition."
                    className={inputClass}
                />
                <p className="text-xs text-muted-foreground">
                    {form.description.trim().length}/2000 characters
                </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <label htmlFor="listing-category" className="text-sm font-medium">
                        Category
                    </label>
                    <select
                        id="listing-category"
                        required
                        disabled={isLocked || categoriesLoading}
                        value={form.categorySlug}
                        onChange={(event) =>
                            setForm((prev) => ({
                                ...prev,
                                categorySlug: event.target.value,
                            }))
                        }
                        className={inputClass}
                    >
                        <option value="">
                            {categoriesLoading ? "Loading categories..." : "Select a category"}
                        </option>
                        {categories.map((category) => (
                            <option key={category.slug} value={category.slug}>
                                {category.name}
                            </option>
                        ))}
                    </select>
                    {categoriesError && (
                        <p role="alert" className="text-xs text-destructive">
                            {categoriesError}
                        </p>
                    )}
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="listing-condition" className="text-sm font-medium">
                        Condition
                    </label>
                    <select
                        id="listing-condition"
                        required
                        disabled={isLocked}
                        value={form.condition}
                        onChange={(event) =>
                            setForm((prev) => ({
                                ...prev,
                                condition: event.target.value as ListingCondition,
                            }))
                        }
                        className={inputClass}
                    >
                        {CONDITION_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <label htmlFor="listing-daily-price" className="text-sm font-medium">
                        Daily price (INR)
                    </label>
                    <input
                        id="listing-daily-price"
                        type="text"
                        inputMode="decimal"
                        required
                        disabled={isLocked}
                        value={form.dailyPrice}
                        onChange={(event) =>
                            setForm((prev) => ({
                                ...prev,
                                dailyPrice: event.target.value,
                            }))
                        }
                        placeholder="0.00"
                        className={inputClass}
                    />
                    <p className="text-xs text-muted-foreground">
                        Enter 0 for a free listing, or a decimal amount (e.g. 35.50).
                    </p>
                </div>

                <div className="space-y-1.5">
                    <label htmlFor="listing-max-days" className="text-sm font-medium">
                        Max rental duration (days)
                    </label>
                    <input
                        id="listing-max-days"
                        type="number"
                        min={1}
                        max={30}
                        step={1}
                        required
                        disabled={isLocked}
                        value={form.maxRentalDays}
                        onChange={(event) =>
                            setForm((prev) => ({
                                ...prev,
                                maxRentalDays: event.target.value,
                            }))
                        }
                        className={inputClass}
                    />
                    <p className="text-xs text-muted-foreground">
                        Between 1 and 30 inclusive days.
                    </p>
                </div>
            </div>

            <div className="space-y-1.5">
                <label htmlFor="listing-pickup-location" className="text-sm font-medium">
                    Preferred pickup location
                </label>
                <input
                    id="listing-pickup-location"
                    type="text"
                    required
                    maxLength={250}
                    disabled={isLocked}
                    value={form.preferredPickupLocation}
                    onChange={(event) =>
                        setForm((prev) => ({
                            ...prev,
                            preferredPickupLocation: event.target.value,
                        }))
                    }
                    placeholder="e.g. Main campus library entrance"
                    className={inputClass}
                />
                <p className="text-xs text-muted-foreground">
                    This location is visible publicly on the listing. Use a public campus spot and do not share a private address.
                </p>
            </div>

            <div className="space-y-1.5">
                <label htmlFor="listing-usage-instructions" className="text-sm font-medium">
                    Usage instructions (optional)
                </label>
                <textarea
                    id="listing-usage-instructions"
                    rows={3}
                    maxLength={1000}
                    disabled={isLocked}
                    value={form.usageInstructions}
                    onChange={(event) =>
                        setForm((prev) => ({
                            ...prev,
                            usageInstructions: event.target.value,
                        }))
                    }
                    placeholder="Any care tips or handling notes for borrowers."
                    className={inputClass}
                />
                <p className="text-xs text-muted-foreground">
                    {form.usageInstructions.trim().length}/1000 characters
                </p>
            </div>

            {extraFields}

            {belowFields}

            {validationError && (
                <p role="alert" className="text-sm text-destructive">
                    {validationError}
                </p>
            )}

            <div className="pt-2">
                <Button type="submit" disabled={isLocked || categoriesLoading}>
                    {submitting ? submittingLabel : submitLabel}
                </Button>
            </div>
        </form>
    );
}
