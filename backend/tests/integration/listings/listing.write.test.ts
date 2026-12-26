import {
    describe,
    expect,
    it,
    vi,
    beforeEach,
    afterEach,
} from "vitest";

import sharp from "sharp";

import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

import prisma from "../../../src/db/prisma.js";

import {
    createListing,
    updateListing,
    replaceListingImages,
} from "../../../src/modules/listings/listing.service.js";

import {
    createListingSchema,
} from "../../../src/modules/listings/listing.validators.js";

import {
    readDatabaseClock,
} from "../../../src/modules/listings/listing.transaction.js";

import type {
    ListingMultipartPayload,
} from "../../../src/modules/listings/listing.multipart.js";

import type {
    ListingImageStorage,
} from "../../../src/modules/listings/listing.image-storage.js";

let directory: string;

let ownerId: string;
let borrowerId: string;
let collegeId: string;

let userIds: string[];

const listingInput = createListingSchema.parse({
    title: "Scientific Calculator",
    description: "Functional calculator",
    categorySlug: "calculators-instruments",
    condition: "GOOD",
    dailyPrice: "35.50",
    preferredPickupLocation: "College library",
    maxRentalDays: 7,
});

function createMockStorage() {
    return {
        upload: vi.fn(
            async (_path: string, publicId: string) => ({
                cloudinaryPublicId: publicId,
                imageUrl: `https://example.com/${publicId}.webp`,
            }),
        ),

        destroy: vi.fn(
            async (_publicId: string): Promise<void> => {},
        ),
    } satisfies ListingImageStorage;
}

async function createUser() {
    const unique = randomUUID();

    const user = await prisma.user.create({
        data: {
            googleSub: unique,
            email: `${unique}@example.test`,
            name: "Test User",
            collegeId,
        },
    });

    userIds.push(user.id);

    return user.id;
}

async function createPayload(
    imageCount: number,
): Promise<ListingMultipartPayload> {
    const files: Express.Multer.File[] = [];

    for (let index = 0; index < imageCount; index++) {
        const buffer = await sharp({
            create: {
                width: 32,
                height: 32,
                channels: 3,
                background: "#ffffff",
            },
        })
            .png()
            .toBuffer();

        const filename = `${randomUUID()}.png`;
        const path = join(directory, filename);

        await writeFile(path, buffer);

        files.push({
            fieldname: "images",
            originalname: filename,
            encoding: "7bit",
            mimetype: "image/png",

            size: buffer.length,

            destination: directory,
            filename,
            path,

            buffer,
            stream: Readable.from([buffer]),
        });
    }

    return {
        data: {},
        directory,
        files,
    };
}

async function createTestListing(
    imageCount = 1,
) {
    const storage = createMockStorage();

    const listing = await createListing(
        ownerId,
        listingInput,
        await createPayload(imageCount),
        storage,
    );

    return {
        listing,
        storage,
    };
}

beforeEach(async () => {
    userIds = [];

    directory = await mkdtemp(
        join(tmpdir(), "rentloop-listing-test-"),
    );

    const college = await prisma.college.findFirst({
        select: {
            id: true,
        },
    });

    if (!college) {
        throw new Error("Seeded college required");
    }

    collegeId = college.id;

    ownerId = await createUser();
    borrowerId = await createUser();
});

afterEach(async () => {
    try {
        await prisma.notificationOutbox.deleteMany({
            where: {
                booking: {
                    listing: {
                        ownerId: {
                            in: userIds,
                        },
                    },
                },
            },
        });

        await prisma.calendarClaim.deleteMany({
            where: {
                listing: {
                    ownerId: {
                        in: userIds,
                    },
                },
            },
        });

        await prisma.booking.deleteMany({
            where: {
                listing: {
                    ownerId: {
                        in: userIds,
                    },
                },
            },
        });

        await prisma.listing.deleteMany({
            where: {
                ownerId: {
                    in: userIds,
                },
            },
        });

        await prisma.user.deleteMany({
            where: {
                id: {
                    in: userIds,
                },
            },
        });

    } finally {
        await rm(directory, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 100,
        });
    }
});

describe("Listing creation", () => {
    it("creates a listing and ordered gallery atomically", async () => {
        const { listing } = await createTestListing(2);

        expect(listing.owner.id).toBe(ownerId);
        expect(listing.college.id).toBe(collegeId);

        expect(listing.dailyPrice).toBe("35.50");
        expect(listing.status).toBe("PUBLISHED");

        expect(listing.images).toHaveLength(2);

        expect(
            listing.images.map((image) => image.position),
        ).toEqual([1, 2]);

        expect(listing.coverImage.position).toBe(1);

        const persisted = await prisma.listing.findUnique({
            where: {
                id: listing.id,
            },

            include: {
                images: true,
            },
        });

        expect(persisted?.images).toHaveLength(2);
    });

    it("rejects invalid categories before uploading", async () => {
        const storage = createMockStorage();

        await expect(
            createListing(
                ownerId,
                {
                    ...listingInput,
                    categorySlug: "unknown-category",
                },
                await createPayload(1),
                storage,
            ),
        ).rejects.toMatchObject({
            statusCode: 400,
            code: "VALIDATION_ERROR",
        });

        expect(storage.upload).not.toHaveBeenCalled();
    });

    it("rejects a listing without images", async () => {
        const storage = createMockStorage();

        await expect(
            createListing(
                ownerId,
                listingInput,
                await createPayload(0),
                storage,
            ),
        ).rejects.toMatchObject({
            statusCode: 400,
        });

        expect(storage.upload).not.toHaveBeenCalled();
    });

    it("cleans new assets when persistence preconditions fail", async () => {
        const storage = createMockStorage();

        storage.upload.mockImplementationOnce(
            async (_path, publicId) => {
                // Simulate a precondition changing after
                // the preflight check and during upload.
                await prisma.user.update({
                    where: {
                        id: ownerId,
                    },

                    data: {
                        collegeId: null,
                    },
                });

                return {
                    cloudinaryPublicId: publicId,
                    imageUrl: `https://example.com/${publicId}.webp`,
                };
            },
        );

        await expect(
            createListing(
                ownerId,
                listingInput,
                await createPayload(1),
                storage,
            ),
        ).rejects.toMatchObject({
            code: "ONBOARDING_REQUIRED",
        });

        expect(
            await prisma.listing.count({
                where: {
                    ownerId,
                },
            }),
        ).toBe(0);

        expect(storage.destroy).toHaveBeenCalledTimes(1);
    });
});

describe("Listing ownership and editing", () => {
    it("allows the owner to update listing metadata", async () => {
        const { listing } = await createTestListing();

        const updated = await updateListing(
            ownerId,
            listing.id,
            {
                title: "Updated Calculator",
                dailyPrice: "45.00",
            },
        );

        expect(updated.title).toBe(
            "Updated Calculator",
        );

        expect(updated.dailyPrice).toBe("45.00");

        // PATCH must preserve unchanged fields.
        expect(updated.maxRentalDays).toBe(7);
        expect(updated.owner.id).toBe(ownerId);
    });

    it("rejects modification by a non-owner", async () => {
        const { listing } = await createTestListing();

        await expect(
            updateListing(
                borrowerId,
                listing.id,
                { title: "Unauthorized edit" },
            ),
        ).rejects.toMatchObject({
            statusCode: 403,
            code: "FORBIDDEN",
        });
    });

    it("does not expose hidden listings to non-owners", async () => {
        const { listing } = await createTestListing();

        // Direct fixture preparation; lifecycle endpoint
        // is implemented in Phase 7.5.
        await prisma.listing.update({
            where: {
                id: listing.id,
            },

            data: {
                status: "PAUSED",
            },
        });

        await expect(
            updateListing(
                borrowerId,
                listing.id,
                { title: "Unauthorized edit" },
            ),
        ).rejects.toMatchObject({
            statusCode: 404,
            code: "NOT_FOUND",
        });
    });

    it("preserves updatedAt for same-value edits", async () => {
        const { listing } = await createTestListing();

        const updated = await updateListing(
            ownerId,
            listing.id,
            {
                title: listing.title,
                dailyPrice: listing.dailyPrice,
            },
        );

        expect(updated.updatedAt).toBe(
            listing.updatedAt,
        );
    });
});

describe("Listing gallery replacement", () => {
    it("retains existing IDs and replaces removed assets", async () => {
        const { listing, storage } =
            await createTestListing(2);

        const first = listing.images[0];
        const second = listing.images[1];

        if (!first || !second) {
            throw new Error("Expected two images");
        }

        const removed = await prisma.listingImage.findUnique({
            where: {
                id: first.id,
            },
        });

        const updated = await replaceListingImages(
            ownerId,
            listing.id,

            {
                order: [
                    { imageId: second.id },
                    { uploadIndex: 0 },
                ],
            },

            await createPayload(1),

            storage,
        );

        expect(updated.images).toHaveLength(2);

        expect(updated.coverImage.id).toBe(second.id);

        expect(
            updated.images.map((image) => image.position),
        ).toEqual([1, 2]);

        expect(
            await prisma.listingImage.findUnique({
                where: {
                    id: first.id,
                },
            }),
        ).toBeNull();

        expect(storage.destroy).toHaveBeenCalledWith(
            removed?.cloudinaryPublicId,
        );
    });

    it("reorders retained images without new uploads", async () => {
        const { listing, storage } =
            await createTestListing(2);

        const first = listing.images[0];
        const second = listing.images[1];

        if (!first || !second) {
            throw new Error("Expected two images");
        }

        storage.upload.mockClear();

        const updated = await replaceListingImages(
            ownerId,
            listing.id,

            {
                order: [
                    { imageId: second.id },
                    { imageId: first.id },
                ],
            },

            await createPayload(0),

            storage,
        );

        expect(updated.coverImage.id).toBe(second.id);

        expect(
            updated.images.map((image) => image.id),
        ).toEqual([
            second.id,
            first.id,
        ]);

        expect(storage.upload).not.toHaveBeenCalled();
        expect(storage.destroy).not.toHaveBeenCalled();
    });

    it("rejects an unknown retained image ID", async () => {
        const { listing, storage } =
            await createTestListing();

        await expect(
            replaceListingImages(
                ownerId,
                listing.id,
                {
                    order: [
                        { imageId: randomUUID() },
                    ],
                },
                await createPayload(0),
                storage,
            ),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "IMAGE_SET_CHANGED",
        });
    });
});

describe("Listing commitment protection", () => {
    it("commits expiry reconciliation even when a material edit is rejected", async () => {
        const { listing } = await createTestListing();

        const clock = await readDatabaseClock(prisma);

        const today = new Date(
            `${clock.today}T00:00:00.000Z`,
        );

        const yesterday = new Date(today);

        yesterday.setUTCDate(
            yesterday.getUTCDate() - 1,
        );

        // Expired pending request.
        const expired = await prisma.booking.create({
            data: {
                listingId: listing.id,
                borrowerId,

                startDate: yesterday,
                endDate: yesterday,

                dailyPriceSnapshot: "35.50",

                status: "PENDING",

                createdAt: new Date(
                    clock.now.getTime() - 10_800_000,
                ),

                pendingExpiresAt: new Date(
                    clock.now.getTime() - 3_600_000,
                ),

                borrowerContactEmail:
                    "borrower@example.test",
            },
        });

        // A separate, valid confirmed commitment.
        const confirmed = await prisma.booking.create({
            data: {
                listingId: listing.id,
                borrowerId,

                startDate: today,
                endDate: today,

                dailyPriceSnapshot: "35.50",

                status: "CONFIRMED",

                createdAt: new Date(
                    clock.now.getTime() - 7_200_000,
                ),

                pendingExpiresAt: new Date(
                    clock.now.getTime() + 3_600_000,
                ),

                approvedAt: new Date(
                    clock.now.getTime() - 1_000,
                ),

                borrowerContactEmail:
                    "borrower@example.test",

                lenderContactEmail:
                    "owner@example.test",
            },
        });

        await prisma.calendarClaim.create({
            data: {
                listingId: listing.id,
                bookingId: confirmed.id,
                claimDate: today,
                claimType: "RESERVATION",
            },
        });

        // A material edit must fail.
        await expect(
            updateListing(
                ownerId,
                listing.id,
                {
                    condition: "POOR",
                },
            ),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "COMMITMENT_EXISTS",
        });

        // But expiry reconciliation must stay committed.
        const reconciled =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: expired.id,
                },
            });

        expect(reconciled.status).toBe("EXPIRED");

        expect(reconciled.closedReason).toBe(
            "PENDING_EXPIRED",
        );

        expect(
            reconciled.borrowerContactEmail,
        ).toBeNull();

        expect(
            await prisma.notificationOutbox.count({
                where: {
                    bookingId: expired.id,
                    eventType: "BOOKING_EXPIRED",
                    recipientId: borrowerId,
                },
            }),
        ).toBe(1);

        // Commercial edits are still allowed.
        const updated = await updateListing(
            ownerId,
            listing.id,
            {
                dailyPrice: "75.00",
                maxRentalDays: 3,
            },
        );

        expect(updated.dailyPrice).toBe("75.00");
        expect(updated.maxRentalDays).toBe(3);

        // Existing confirmed quote remains unchanged.
        const existingBooking =
            await prisma.booking.findUniqueOrThrow({
                where: {
                    id: confirmed.id,
                },
            });

        expect(
            existingBooking.dailyPriceSnapshot.toFixed(2),
        ).toBe("35.50");

        expect(existingBooking.status).toBe("CONFIRMED");
    });
});