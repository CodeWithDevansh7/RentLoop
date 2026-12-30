import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { ArrowLeft, ArrowRight, ImageOff, ImagePlus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    ALLOWED_IMAGE_MIME_TYPES,
    LISTING_IMAGE_LIMITS,
    validateImageFile,
} from "../listing-form-utils";
import type { GalleryEditorItem } from "../listing.types";

interface ListingGalleryEditorProps {
    items: GalleryEditorItem[];
    onChange: (next: GalleryEditorItem[]) => void;
    disabled?: boolean;
    idPrefix?: string;
}

export function ListingGalleryEditor({
    items,
    onChange,
    disabled = false,
    idPrefix = "listing-images",
}: ListingGalleryEditorProps) {
    const [selectionError, setSelectionError] = useState("");
    const [failedImageUrls, setFailedImageUrls] = useState<Set<string>>(
        () => new Set()
    );
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const createdUrlsRef = useRef<Set<string>>(new Set());
    const nextKeyRef = useRef(0);

    // Revoke any remaining preview URLs when the editor unmounts.
    useEffect(() => {
        const urls = createdUrlsRef.current;

        return () => {
            for (const url of urls) {
                URL.revokeObjectURL(url);
            }
            urls.clear();
        };
    }, []);

    function revokePreviewUrl(url: string) {
        if (createdUrlsRef.current.has(url)) {
            URL.revokeObjectURL(url);
            createdUrlsRef.current.delete(url);
        }
    }

    function handleFilesSelected(event: ChangeEvent<HTMLInputElement>) {
        setSelectionError("");

        const selected = Array.from(event.target.files ?? []);
        event.target.value = "";

        if (selected.length === 0) {
            return;
        }

        const remainingSlots = LISTING_IMAGE_LIMITS.MAX_IMAGES - items.length;

        if (remainingSlots <= 0) {
            setSelectionError(
                `You can upload at most ${LISTING_IMAGE_LIMITS.MAX_IMAGES} images.`
            );
            return;
        }

        const errors: string[] = [];
        const added: GalleryEditorItem[] = [];

        for (const file of selected) {
            if (added.length >= remainingSlots) {
                errors.push(
                    `Only ${LISTING_IMAGE_LIMITS.MAX_IMAGES} images are allowed per listing.`
                );
                break;
            }

            const error = validateImageFile(file);
            if (error) {
                errors.push(error);
                continue;
            }

            const previewUrl = URL.createObjectURL(file);
            createdUrlsRef.current.add(previewUrl);

            added.push({
                kind: "new",
                key: `new-${++nextKeyRef.current}`,
                file,
                previewUrl,
            });
        }

        if (errors.length > 0) {
            setSelectionError(errors.join(" "));
        }

        if (added.length > 0) {
            onChange([...items, ...added]);
        }
    }

    function handleRemove(index: number) {
        setSelectionError("");
        const target = items[index];

        if (target?.kind === "new") {
            revokePreviewUrl(target.previewUrl);
        }

        onChange(items.filter((_, i) => i !== index));
    }

    function handleMove(index: number, delta: -1 | 1) {
        const targetIndex = index + delta;
        if (targetIndex < 0 || targetIndex >= items.length) {
            return;
        }

        const next = [...items];
        const [moved] = next.splice(index, 1);
        next.splice(targetIndex, 0, moved);
        onChange(next);
    }

    const canAddMore = items.length < LISTING_IMAGE_LIMITS.MAX_IMAGES;

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <label
                        htmlFor={`${idPrefix}-input`}
                        className="text-sm font-medium"
                    >
                        Images ({items.length}/{LISTING_IMAGE_LIMITS.MAX_IMAGES})
                    </label>
                    <p className="text-xs text-muted-foreground">
                        JPEG, PNG, or WebP. Max 5 MiB per file. First image is the cover.
                    </p>
                </div>

                <div>
                    <input
                        ref={fileInputRef}
                        id={`${idPrefix}-input`}
                        type="file"
                        accept={ALLOWED_IMAGE_MIME_TYPES.join(",")}
                        multiple
                        disabled={disabled || !canAddMore}
                        onChange={handleFilesSelected}
                        className="sr-only"
                    />
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={disabled || !canAddMore}
                        onClick={() => fileInputRef.current?.click()}
                    >
                        <ImagePlus className="size-4" aria-hidden="true" />
                        Add images
                    </Button>
                </div>
            </div>

            {selectionError && (
                <p role="alert" className="text-sm text-destructive">
                    {selectionError}
                </p>
            )}

            {items.length === 0 ? (
                <div className="rounded-md border border-dashed bg-muted/40 p-6 text-center text-sm text-muted-foreground">
                    No images selected. Add 1 to 5 images to publish this listing.
                </div>
            ) : (
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((item, index) => {
                        const key = item.kind === "existing" ? item.id : item.key;
                        const src = item.kind === "existing" ? item.url : item.previewUrl;
                        const label =
                            item.kind === "existing"
                                ? `Existing image ${index + 1}`
                                : item.file.name;
                        const isCover = index === 0;

                        return (
                            <li
                                key={key}
                                className="flex h-full flex-col overflow-hidden rounded-md border bg-card"
                            >
                                <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-muted">
                                    {!failedImageUrls.has(src) ? (
                                        <img
                                            src={src}
                                            alt={label}
                                            onError={() =>
                                                setFailedImageUrls((prev) => {
                                                    const next = new Set(prev);
                                                    next.add(src);
                                                    return next;
                                                })
                                            }
                                            className="absolute inset-0 h-full w-full object-contain"
                                        />
                                    ) : (
                                        <div
                                            aria-hidden="true"
                                            className="absolute inset-0 grid h-full w-full place-items-center text-muted-foreground"
                                        >
                                            <ImageOff className="size-7 opacity-60" />
                                        </div>
                                    )}
                                    {isCover && (
                                        <span className="absolute left-2 top-2 z-10 rounded bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
                                            Cover
                                        </span>
                                    )}
                                    <span className="absolute right-2 top-2 z-10 rounded border bg-background/90 px-1.5 py-0.5 text-xs text-foreground">
                                        {item.kind === "existing" ? "Saved" : "New"}
                                    </span>
                                </div>

                                <div className="mt-auto flex min-w-0 items-center justify-between gap-2 p-2">
                                    <span
                                        className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
                                        title={label}
                                    >
                                        {label}
                                    </span>

                                    <div className="flex shrink-0 items-center gap-1">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon-xs"
                                            aria-label={`Move image ${index + 1} left`}
                                            disabled={disabled || index === 0}
                                            onClick={() => handleMove(index, -1)}
                                        >
                                            <ArrowLeft />
                                        </Button>

                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon-xs"
                                            aria-label={`Move image ${index + 1} right`}
                                            disabled={disabled || index === items.length - 1}
                                            onClick={() => handleMove(index, 1)}
                                        >
                                            <ArrowRight />
                                        </Button>

                                        <Button
                                            type="button"
                                            variant="destructive"
                                            size="icon-xs"
                                            aria-label={`Remove image ${index + 1}`}
                                            disabled={disabled}
                                            onClick={() => handleRemove(index)}
                                        >
                                            <Trash2 />
                                        </Button>
                                    </div>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
