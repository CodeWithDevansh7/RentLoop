import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

import type {
    GalleryEditorItem,
    ListingDetail,
    ListingFieldsInput,
} from "../../src/features/listings/listing.types";

const CSRF = `${"a".repeat(43)}.${"b".repeat(43)}`;

const LISTING_ID = "550e8400-e29b-41d4-a716-446655440000";
const IMG_1 = "11111111-1111-4111-8111-111111111111";
const IMG_2 = "22222222-2222-4222-8222-222222222222";

const sampleListing: ListingDetail = {
    id: LISTING_ID,
    title: "Casio scientific calculator",
    description: "Functional, includes case.",
    category: {
        id: 2,
        slug: "calculators-instruments",
        name: "Calculators & Instruments",
    },
    college: {
        id: "33333333-3333-4333-8333-333333333333",
        name: "Test College",
    },
    condition: "GOOD",
    dailyPrice: "35.50",
    currency: "INR",
    maxRentalDays: 7,
    preferredPickupLocation: "Main college library entrance",
    usageInstructions: "Keep in protective case",
    coverImage: {
        id: IMG_1,
        url: "https://example.com/1.jpg",
        position: 1,
    },
    images: [
        { id: IMG_1, url: "https://example.com/1.jpg", position: 1 },
        { id: IMG_2, url: "https://example.com/2.jpg", position: 2 },
    ],
    rating: { average: null, count: 0 },
    owner: {
        id: "44444444-4444-4444-8444-444444444444",
        name: "Owner Name",
        avatarUrl: null,
    },
    status: "PUBLISHED",
    createdAt: "2026-12-27T10:00:00.000Z",
    updatedAt: "2026-12-27T10:00:00.000Z",
};

const sampleInput: ListingFieldsInput = {
    title: sampleListing.title,
    description: sampleListing.description,
    categorySlug: sampleListing.category.slug,
    condition: sampleListing.condition,
    dailyPrice: sampleListing.dailyPrice,
    preferredPickupLocation: sampleListing.preferredPickupLocation,
    usageInstructions: sampleListing.usageInstructions,
    maxRentalDays: sampleListing.maxRentalDays,
};

function success(data: unknown, status = 200) {
    return Response.json({ success: true, data }, { status });
}

function failure(status: number, code: string, message = code) {
    return Response.json(
        {
            success: false,
            error: { code, message },
        },
        { status }
    );
}

describe("Listings write API and helpers", () => {
    beforeEach(() => {
        vi.resetModules();
        vi.stubGlobal("document", {
            cookie: `rl_csrf=${CSRF}`,
        });
        vi.stubGlobal("navigator", {});
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("sends a multipart POST request with ordered images and no manual Content-Type header", async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(success(sampleListing, 201));
        vi.stubGlobal("fetch", fetchMock);

        const { createListing } = await import(
            "../../src/features/listings/listings-api"
        );

        const fileA = new File(["a"], "first.jpg", { type: "image/jpeg" });
        const fileB = new File(["b"], "second.png", { type: "image/png" });

        const result = await createListing(sampleInput, [fileA, fileB]);

        expect(result.data.id).toBe(LISTING_ID);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe("/api/v1/listings");
        expect(options.method).toBe("POST");
        expect(options.credentials).toBe("same-origin");

        const headers = new Headers(options.headers);
        expect(headers.get("X-CSRF-Token")).toBe(CSRF);
        expect(headers.get("Content-Type")).toBeNull();

        const body = options.body as FormData;
        expect(body).toBeInstanceOf(FormData);
        expect(JSON.parse(String(body.get("data")))).toEqual(sampleInput);

        const uploaded = body.getAll("images") as File[];
        expect(uploaded).toHaveLength(2);
        expect(uploaded[0].name).toBe("first.jpg");
        expect(uploaded[1].name).toBe("second.png");
    });

    it("sends a JSON PATCH request with only changed metadata fields", async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(success(sampleListing));
        vi.stubGlobal("fetch", fetchMock);

        const { computeListingMetadataPatch, hasMetadataChanges } = await import(
            "../../src/features/listings/listing-form-utils"
        );
        const { updateListing } = await import(
            "../../src/features/listings/listings-api"
        );

        const unchanged = computeListingMetadataPatch(sampleListing, sampleInput, false);
        expect(hasMetadataChanges(unchanged)).toBe(false);

        const patch = computeListingMetadataPatch(
            sampleListing,
            {
                ...sampleInput,
                dailyPrice: "0.00",
                usageInstructions: null,
            },
            true
        );

        expect(patch).toEqual({
            dailyPrice: "0.00",
            usageInstructions: null,
            useProfileCollege: true,
        });

        await updateListing(LISTING_ID, patch);

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/listings/${LISTING_ID}`);
        expect(options.method).toBe("PATCH");

        const headers = new Headers(options.headers);
        expect(headers.get("Content-Type")).toBe("application/json");
        expect(headers.get("X-CSRF-Token")).toBe(CSRF);
        expect(JSON.parse(String(options.body))).toEqual(patch);
    });

    it("builds and sends a multipart PUT gallery replacement preserving retained IDs and upload indexes", async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(success(sampleListing));
        vi.stubGlobal("fetch", fetchMock);

        const {
            buildGalleryReplacementPayload,
            hasGalleryChanged,
            toExistingGalleryItems,
        } = await import("../../src/features/listings/listing-form-utils");
        const { replaceListingImages } = await import(
            "../../src/features/listings/listings-api"
        );

        const initialItems = toExistingGalleryItems(sampleListing.images);
        expect(hasGalleryChanged(sampleListing.images, initialItems)).toBe(false);

        const newFile0 = new File(["n0"], "new-cover.webp", { type: "image/webp" });
        const newFile1 = new File(["n1"], "new-last.jpg", { type: "image/jpeg" });

        const editedItems: GalleryEditorItem[] = [
            { kind: "new", key: "k0", file: newFile0, previewUrl: "blob:0" },
            { kind: "existing", id: IMG_2, url: "https://example.com/2.jpg" },
            { kind: "new", key: "k1", file: newFile1, previewUrl: "blob:1" },
        ];

        expect(hasGalleryChanged(sampleListing.images, editedItems)).toBe(true);

        const { order, files } = buildGalleryReplacementPayload(editedItems);
        expect(order).toEqual([
            { uploadIndex: 0 },
            { imageId: IMG_2 },
            { uploadIndex: 1 },
        ]);
        expect(files.map((file) => file.name)).toEqual([
            "new-cover.webp",
            "new-last.jpg",
        ]);

        await replaceListingImages(LISTING_ID, order, files);

        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toBe(`/api/v1/listings/${LISTING_ID}/images`);
        expect(options.method).toBe("PUT");

        const headers = new Headers(options.headers);
        expect(headers.get("Content-Type")).toBeNull();
        expect(headers.get("X-CSRF-Token")).toBe(CSRF);

        const body = options.body as FormData;
        expect(JSON.parse(String(body.get("data")))).toEqual({ order });
        const uploaded = body.getAll("images") as File[];
        expect(uploaded.map((file) => file.name)).toEqual([
            "new-cover.webp",
            "new-last.jpg",
        ]);
    });

    it("detects pure reordering as a gallery change", async () => {
        const { hasGalleryChanged, toExistingGalleryItems } = await import(
            "../../src/features/listings/listing-form-utils"
        );

        const [first, second] = toExistingGalleryItems(sampleListing.images);
        expect(hasGalleryChanged(sampleListing.images, [second, first])).toBe(true);
    });

    it("propagates and formats relevant API error codes without retrying mutations", async () => {
        const cases: [number, string, string][] = [
            [409, "IMAGE_SET_CHANGED", "Reload the current gallery"],
            [409, "COMMITMENT_EXISTS", "confirmed or active bookings"],
            [409, "INVALID_STATE", "cannot be edited"],
            [403, "FORBIDDEN", "permission"],
            [403, "ONBOARDING_REQUIRED", "onboarding"],
            [413, "PAYLOAD_TOO_LARGE", "5 MiB"],
            [415, "UNSUPPORTED_MEDIA_TYPE", "JPEG, PNG, and WebP"],
            [502, "EXTERNAL_SERVICE_ERROR", "upload service failed"],
            [400, "VALIDATION_ERROR", "Invalid title"],
        ];

        const { ApiError } = await import("../../src/features/auth/auth-client");
        const { formatListingApiError } = await import(
            "../../src/features/listings/listing-form-utils"
        );
        const { updateListing } = await import(
            "../../src/features/listings/listings-api"
        );

        for (const [status, code, expectedSubstring] of cases) {
            const fetchMock = vi
                .fn()
                .mockResolvedValueOnce(
                    failure(status, code, code === "VALIDATION_ERROR" ? "Invalid title" : "")
                );
            vi.stubGlobal("fetch", fetchMock);

            let caught: unknown;
            try {
                await updateListing(LISTING_ID, { title: "New Title" });
            } catch (error) {
                caught = error;
            }

            expect(fetchMock).toHaveBeenCalledTimes(1);
            expect(caught).toBeInstanceOf(ApiError);
            expect(caught).toMatchObject({ status, code });
            expect(
                formatListingApiError(caught, "Fallback")
            ).toContain(expectedSubstring);
        }
    });
});
