import { Prisma } from "../../generated/prisma/client.js";

import prisma from "../../db/prisma.js";

import { AppError } from "../../utils/app-error.js";

import {
    getPageResult,
    type PaginationInput,
} from "../../utils/pagination.js";

import {
    TRANSACTION_OPTIONS,
    configureTransaction,
} from "../../utils/transaction.js";

import type {
    CreateListingInput,
    UpdateListingInput,
    ListingDetailDto,
} from "./listing.types.js";

import type {
    ListingDetailRow,
    ListingSummaryRow,
} from "./listing.projections.js";

import type {
    ListingMultipartPayload,
} from "./listing.multipart.js";

import type {
    GalleryReplacementInput,
} from "./listing.media.validators.js";

import {
    findListingActor,
    findListingCategory,
    createListingRecord,
    findListingDetail,
    findListingOwnership,
    getListingRating,
    updateListingRecord,
    hasListingCommitment,
    findListingImageRecords,
    findMarketplaceListings,
    findMyListings,
    getListingRatings,
    type MarketplaceQuery,
    type OwnerListingsQuery,
} from "./listing.repository.js";

import {
    normalizeListingImages,
} from "./listing.image-validator.js";

import {
    uploadListingImages,
    cleanupListingImages,
} from "./listing.image-storage.js";

import type {
    UploadedListingImage,
    ListingImageStorage,
} from "./listing.image-storage.js";

import {
    runListingTransaction,
    lockListing,
    readDatabaseClock,
} from "./listing.transaction.js";

import type {
    ListingActionClock,
} from "./listing.transaction.js";

import {
    reconcileListingBookings,
    rejectListingPendingBookings,
} from "../bookings/booking.reconciliation.js";

import {
    LISTING_IMAGE_LIMITS as LIMITS,
} from "./listing.media.constants.js";

import {
    toListingDetailDto,
    toListingSummaryDto,
} from "./listing.mapper.js";

// ====================
// Transaction outcomes
// ====================

type MutationOutcome<T> =
    | { ok: true; value: T }
    | { ok: false; error: AppError };

function success<T>(
    value: T,
): MutationOutcome<T> {
    return {
        ok: true,
        value,
    };
}

function failure(
    error: AppError,
): { ok: false; error: AppError } {
    return {
        ok: false,
        error,
    };
}

function unwrap<T>(
    outcome: MutationOutcome<T>,
): T {
    if (!outcome.ok) {
        throw outcome.error;
    }

    return outcome.value;
}

// ====================
// Error helpers
// ====================

function listingNotFound(): AppError {
    return new AppError(
        404,
        "NOT_FOUND",
        "Listing not found",
    );
}

function archivedListingError(): AppError {
    return new AppError(
        409,
        "INVALID_STATE",
        "Archived listings cannot be edited",
    );
}

function categoryNotFound(): AppError {
    return new AppError(
        400,
        "VALIDATION_ERROR",
        "Unknown listing category",
    );
}

function imageSetChanged(): AppError {
    return new AppError(
        409,
        "IMAGE_SET_CHANGED",
        "The listing image set has changed",
    );
}

function invalidSession(): AppError {
    return new AppError(
        401,
        "INVALID_SESSION",
        "Invalid user session",
    );
}

function onboardingRequired(): AppError {
    return new AppError(
        403,
        "ONBOARDING_REQUIRED",
        "Complete onboarding before managing listings",
    );
}

// PostgreSQL text columns cannot contain NUL characters.
function assertValidListingText(input: object): void {
    if (
        Object.values(input).some(
            (value) =>
                typeof value === "string" &&
                value.includes("\0"),
        )
    ) {
        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Listing text contains invalid characters",
        );
    }
}

// ====================
// Resource authorization
// ====================

function getOwnershipError(
    listing: {
        ownerId: string;
        status: string;
    } | null,
    userId: string,
): AppError | null {
    if (!listing) {
        return listingNotFound();
    }

    if (listing.ownerId !== userId) {
        // Do not disclose hidden listings to other users.
        if (listing.status !== "PUBLISHED") {
            return listingNotFound();
        }

        return new AppError(
            403,
            "FORBIDDEN",
            "You do not own this listing",
        );
    }

    return null;
}

export async function assertListingEditable(
    userId: string,
    listingId: string,
): Promise<void> {
    const listing = await findListingOwnership(
        prisma,
        listingId,
    );

    const error = getOwnershipError(
        listing,
        userId,
    );

    if (error) {
        throw error;
    }

    if (listing?.status === "ARCHIVED") {
        throw archivedListingError();
    }
}

async function getOnboardedActor(
    db: Prisma.TransactionClient,
    userId: string,
) {
    const user = await findListingActor(
        db,
        userId,
    );

    if (!user) {
        throw invalidSession();
    }

    if (!user.collegeId) {
        throw onboardingRequired();
    }

    return {
        id: user.id,
        collegeId: user.collegeId,
    };
}

// ====================
// Locked mutation context
// ====================

interface LockedListingContext {
    listing: ListingDetailRow;
    clock: ListingActionClock;
}

async function prepareLockedListing(
    tx: Prisma.TransactionClient,
    userId: string,
    listingId: string,
    allowArchived = false,
): Promise<MutationOutcome<LockedListingContext>> {
    const locked = await lockListing(
        tx,
        listingId,
    );

    if (!locked) {
        return failure(listingNotFound());
    }

    // Always read fresh state after acquiring the lock.
    const listing = await findListingDetail(
        tx,
        listingId,
    );

    if (!listing) {
        return failure(listingNotFound());
    }

    const ownershipError = getOwnershipError(
        {
            ownerId: listing.owner.id,
            status: listing.status,
        },
        userId,
    );

    if (ownershipError) {
        return failure(ownershipError);
    }

    const clock = await readDatabaseClock(tx);

    await reconcileListingBookings(
        tx,
        listingId,
        listing.owner.id,
        clock,
    );

    if (!allowArchived && listing.status === "ARCHIVED") {
        return failure(archivedListingError());
    }

    return success({
        listing,
        clock,
    });
}

// ====================
// Public DTO helper
// ====================

async function toDetailWithRating(
    tx: Prisma.TransactionClient,
    row: ListingDetailRow,
): Promise<ListingDetailDto> {
    const rating = await getListingRating(
        tx,
        row.id,
    );

    return toListingDetailDto(row, rating);
}

// ====================
// Media transaction recovery
// ====================

async function runMediaMutation<T>(
    uploaded: readonly UploadedListingImage[],
    storage: ListingImageStorage | undefined,

    operation: (
        tx: Prisma.TransactionClient,
    ) => Promise<MutationOutcome<T>>,
): Promise<T> {
    const publicIds = uploaded.map(
        (image) => image.cloudinaryPublicId,
    );

    let mayReferenceUploads = false;

    let outcome: MutationOutcome<T>;

    try {
        outcome = await runListingTransaction(
            async (tx) => {
                const result = await operation(tx);

                // Successful callback completion means
                // the following commit could be ambiguous.
                mayReferenceUploads = result.ok;

                return result;
            },
        );

    } catch (error) {
        if (!mayReferenceUploads) {
            await cleanupListingImages(
                publicIds,
                storage,
            );
        } else if (publicIds.length > 0) {
            // Do not delete potentially committed assets.
            console.warn(
                "Ambiguous listing transaction result",
                { publicIds },
            );
        }

        throw error;
    }

    if (!outcome.ok) {
        // Business failure committed reconciliation,
        // but did not persist the new image references.
        await cleanupListingImages(
            publicIds,
            storage,
        );

        throw outcome.error;
    }

    return outcome.value;
}

// ====================
// Listing creation
// ====================

export async function createListing(
    userId: string,
    input: CreateListingInput,
    payload: ListingMultipartPayload,
    storage?: ListingImageStorage,
): Promise<ListingDetailDto> {
    assertValidListingText(input);

    if (
        payload.files.length < LIMITS.MIN_IMAGES ||
        payload.files.length > LIMITS.MAX_IMAGES
    ) {
        throw new AppError(
            400,
            "VALIDATION_ERROR",
            "A listing requires between one and five images",
        );
    }

    // Preflight checks before external uploads.
    await getOnboardedActor(prisma, userId);

    const category = await findListingCategory(
        prisma,
        input.categorySlug,
    );

    if (!category) {
        throw categoryNotFound();
    }

    // Validate every image before uploading any of them.
    const normalized = await normalizeListingImages(
        payload.files,
        payload.directory,
    );

    const uploaded = await uploadListingImages(
        normalized,
        storage,
    );

    return runMediaMutation<ListingDetailDto>(
        uploaded,
        storage,

        async (tx) => {
            // Read the current college at persistence time.
            const actor = await getOnboardedActor(
                tx,
                userId,
            );

            const freshCategory = await findListingCategory(
                tx,
                input.categorySlug,
            );

            if (!freshCategory) {
                return failure(categoryNotFound());
            }

            const listing = await createListingRecord(
                tx,
                {
                    ownerId: actor.id,
                    collegeId: actor.collegeId,
                    categoryId: freshCategory.id,

                    listing: input,

                    images: uploaded,
                },
            );

            // A newly created listing has no reviews.
            return success(
                toListingDetailDto(listing, {
                    average: null,
                    count: 0,
                }),
            );
        },
    );
}

// ====================
// Listing metadata update
// ====================

export async function updateListing(
    userId: string,
    listingId: string,
    input: UpdateListingInput,
): Promise<ListingDetailDto> {
    assertValidListingText(input);

    // Avoid locking listings owned by unrelated users.
    await assertListingEditable(
        userId,
        listingId,
    );

    const outcome = await runListingTransaction<
        MutationOutcome<ListingDetailDto>
    >(async (tx) => {
        const prepared = await prepareLockedListing(
            tx,
            userId,
            listingId,
        );

        if (!prepared.ok) {
            return prepared;
        }

        const { listing, clock } = prepared.value;

        const data: Prisma.ListingUncheckedUpdateInput = {};

        // Material listing fields.

        if (
            input.title !== undefined &&
            input.title !== listing.title
        ) {
            data.title = input.title;
        }

        if (
            input.description !== undefined &&
            input.description !== listing.description
        ) {
            data.description = input.description;
        }

        if (
            input.condition !== undefined &&
            input.condition !== listing.condition
        ) {
            data.condition = input.condition;
        }

        if (
            input.preferredPickupLocation !== undefined &&
            input.preferredPickupLocation !==
                listing.preferredPickupLocation
        ) {
            data.preferredPickupLocation =
                input.preferredPickupLocation;
        }

        if (
            input.usageInstructions !== undefined &&
            input.usageInstructions !== listing.usageInstructions
        ) {
            data.usageInstructions =
                input.usageInstructions;
        }

        if (input.categorySlug !== undefined) {
            const category = await findListingCategory(
                tx,
                input.categorySlug,
            );

            if (!category) {
                return failure(categoryNotFound());
            }

            if (category.id !== listing.category.id) {
                data.categoryId = category.id;
            }
        }

        if (input.useProfileCollege === true) {
            const actor = await findListingActor(
                tx,
                userId,
            );

            if (!actor) {
                return failure(invalidSession());
            }

            if (!actor.collegeId) {
                return failure(onboardingRequired());
            }

            if (actor.collegeId !== listing.college.id) {
                data.collegeId = actor.collegeId;
            }
        }

        // Material changes cannot invalidate commitments.
        const materialChanged =
            Object.keys(data).length > 0;

        if (
            materialChanged &&
            await hasListingCommitment(tx, listingId)
        ) {
            return failure(
                new AppError(
                    409,
                    "COMMITMENT_EXISTS",
                    "Material listing changes are not allowed during an existing rental commitment",
                ),
            );
        }

        // Price and max-duration changes affect only
        // future booking requests.

        if (input.dailyPrice !== undefined) {
            const price = new Prisma.Decimal(
                input.dailyPrice,
            );

            if (!price.equals(listing.dailyPrice)) {
                data.dailyPrice = price;
            }
        }

        if (
            input.maxRentalDays !== undefined &&
            input.maxRentalDays !== listing.maxRentalDays
        ) {
            data.maxRentalDays = input.maxRentalDays;
        }

        // Same-value update does not modify updatedAt.
        if (Object.keys(data).length === 0) {
            return success(
                await toDetailWithRating(tx, listing),
            );
        }

        data.updatedAt = clock.now;

        const updated = await updateListingRecord(
            tx,
            listingId,
            data,
        );

        return success(
            await toDetailWithRating(tx, updated),
        );
    });

    // Throw only after committing deadline reconciliation.
    return unwrap(outcome);
}

// ====================
// Gallery replacement
// ====================

interface GalleryMutationResult {
    listing: ListingDetailDto;
    removedPublicIds: string[];
}

function hasValidRetainedImages(
    input: GalleryReplacementInput,
    imageIds: ReadonlySet<string>,
): boolean {
    return input.order.every(
        (item) =>
            !("imageId" in item) ||
            imageIds.has(item.imageId),
    );
}

export async function replaceListingImages(
    userId: string,
    listingId: string,
    input: GalleryReplacementInput,
    payload: ListingMultipartPayload,
    storage?: ListingImageStorage,
): Promise<ListingDetailDto> {
    // Reject unauthorized requests before uploads.
    await assertListingEditable(
        userId,
        listingId,
    );

    const initialImages = await findListingImageRecords(
        prisma,
        listingId,
    );

    if (
        !hasValidRetainedImages(
            input,
            new Set(initialImages.map((image) => image.id)),
        )
    ) {
        throw imageSetChanged();
    }

    const normalized = await normalizeListingImages(
        payload.files,
        payload.directory,
    );

    const uploaded = await uploadListingImages(
        normalized,
        storage,
    );

    const result =
        await runMediaMutation<GalleryMutationResult>(
            uploaded,
            storage,

            async (tx) => {
                const prepared = await prepareLockedListing(
                    tx,
                    userId,
                    listingId,
                );

                if (!prepared.ok) {
                    return prepared;
                }

                const { listing, clock } = prepared.value;

                // Never rely on the image set read
                // before the Cloudinary uploads.
                const currentImages =
                    await findListingImageRecords(
                        tx,
                        listingId,
                    );

                const currentImageMap = new Map(
                    currentImages.map(
                        (image) => [image.id, image],
                    ),
                );

                if (
                    !hasValidRetainedImages(
                        input,
                        new Set(currentImageMap.keys()),
                    )
                ) {
                    return failure(imageSetChanged());
                }

                const sameGallery =
                    currentImages.length === input.order.length &&
                    input.order.every(
                        (item, index) =>
                            "imageId" in item &&
                            item.imageId ===
                                currentImages[index]?.id,
                    );

                if (sameGallery) {
                    return success({
                        listing: await toDetailWithRating(
                            tx,
                            listing,
                        ),

                        removedPublicIds: [],
                    });
                }

                const retainedIds = new Set(
                    input.order
                        .filter(
                            (item) => "imageId" in item,
                        )
                        .map((item) => item.imageId),
                );

                const removedImages =
                    currentImages.filter(
                        (image) => !retainedIds.has(image.id),
                    );

                // Permit temporary position conflicts while
                // reordering, but validate before committing.
                await tx.$executeRaw`
                    SET CONSTRAINTS
                        listing_image_position_uq
                    DEFERRED
                `;

                if (removedImages.length > 0) {
                    await tx.listingImage.deleteMany({
                        where: {
                            listingId,

                            id: {
                                in: removedImages.map(
                                    (image) => image.id,
                                ),
                            },
                        },
                    });
                }

                for (
                    const [index, item]
                    of input.order.entries()
                ) {
                    const position = index + 1;

                    if ("imageId" in item) {
                        const existing =
                            currentImageMap.get(item.imageId);

                        if (!existing) {
                            throw new Error(
                                "Invalid retained image plan",
                            );
                        }

                        if (existing.position !== position) {
                            await tx.listingImage.update({
                                where: {
                                    id: existing.id,
                                },

                                data: {
                                    position,
                                },
                            });
                        }

                    } else {
                        const image =
                            uploaded[item.uploadIndex];

                        if (!image) {
                            throw new Error(
                                "Invalid upload index",
                            );
                        }

                        await tx.listingImage.create({
                            data: {
                                listingId,

                                cloudinaryPublicId:
                                    image.cloudinaryPublicId,

                                imageUrl: image.imageUrl,

                                position,
                            },
                        });
                    }
                }

                await tx.$executeRaw`
                    SET CONSTRAINTS
                        listing_image_position_uq
                    IMMEDIATE
                `;

                const updated =
                    await updateListingRecord(
                        tx,
                        listingId,
                        {
                            updatedAt: clock.now,
                        },
                    );

                return success({
                    listing: await toDetailWithRating(
                        tx,
                        updated,
                    ),

                    removedPublicIds:
                        removedImages.map(
                            (image) => image.cloudinaryPublicId,
                        ),
                });
            },
        );

    // Delete obsolete external assets only after commit.
    await cleanupListingImages(
        result.removedPublicIds,
        storage,
    );

    return result.listing;
}

function runListingRead<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
    return prisma.$transaction(
        async tx => {
            await configureTransaction(tx);

            return operation(tx);
        },
        {
            ...TRANSACTION_OPTIONS,
            isolationLevel: "RepeatableRead",
        }
    );
}

async function toListingPage(
    db: Prisma.TransactionClient,
    listings: ListingSummaryRow[],
    query: PaginationInput,
) {
    const { data, meta } = getPageResult(
        listings,
        query
    );

    const ratings = await getListingRatings(
        db,
        data.map(listing => listing.id)
    );

    return {
        data: data.map(listing =>
            toListingSummaryDto(
                listing,
                ratings.get(listing.id) ?? {
                    average: null,
                    count: 0,
                }
            )
        ),

        meta,
    };
}

export function browseListings(
    query: MarketplaceQuery,
    viewerCollegeId?: string | null,
) {
    return runListingRead(async tx => {
        const { today } =
            await readDatabaseClock(tx);

        if (
            query.startDate &&
            query.startDate < today
        ) {
            throw new AppError(
                400,
                "VALIDATION_ERROR",
                "Start date cannot be in the past"
            );
        }

        let categoryId: number | undefined;

        if (query.category) {
            const category = await findListingCategory(
                tx,
                query.category
            );

            if (!category) {
                throw new AppError(
                    400,
                    "VALIDATION_ERROR",
                    "Invalid category"
                );
            }

            categoryId = category.id;
        }

        const listings = await findMarketplaceListings(
            tx,
            query,
            today,
            viewerCollegeId,
            categoryId
        );

        return toListingPage(
            tx,
            listings,
            query
        );
    });
}

export function getPublicListing(
    listingId: string,
    viewerId?: string,
) {
    return runListingRead(async tx => {
        const listing = await findListingDetail(
            tx,
            listingId
        );

        if (
            !listing ||
            (
                listing.status !== "PUBLISHED" &&
                listing.owner.id !== viewerId
            )
        ) {
            throw new AppError(
                404,
                "NOT_FOUND",
                "Listing not found"
            );
        }

        const rating = await getListingRating(
            tx,
            listingId
        );

        return toListingDetailDto(
            listing,
            rating
        );
    });
}

export function getMyListings(
    userId: string,
    query: OwnerListingsQuery,
) {
    return runListingRead(async tx => {
        const listings = await findMyListings(
            tx,
            userId,
            query
        );

        return toListingPage(
            tx,
            listings,
            query
        );
    });
}


export async function changeListingStatus(
    userId: string,
    listingId: string,
    status: ListingDetailDto["status"],
) {
    const ownershipError = getOwnershipError(
        await findListingOwnership(prisma, listingId),
        userId
    );

    if (ownershipError) {
        throw ownershipError;
    }

    const outcome = await runListingTransaction(async tx => {
        const prepared = await prepareLockedListing(
            tx,
            userId,
            listingId,
            true
        );

        if (!prepared.ok) {
            return prepared;
        }

        const { listing, clock } = prepared.value;

        // Same-state request is a successful no-op.
        if (listing.status === status) {
            return success({
                listing: await toDetailWithRating(tx, listing),
                rejectedPendingCount: 0,
            });
        }

        if (listing.status === "ARCHIVED") {
            return failure(archivedListingError());
        }

        if (
            status === "ARCHIVED" &&
            await hasListingCommitment(tx, listingId)
        ) {
            return failure(
                new AppError(
                    409,
                    "COMMITMENT_EXISTS",
                    "Cannot archive a listing with existing rental commitments"
                )
            );
        }

        const rejectedPendingCount =
            status === "PUBLISHED"
                ? 0
                : await rejectListingPendingBookings(
                    tx,
                    listingId,
                    status === "PAUSED"
                        ? "LISTING_PAUSED"
                        : "LISTING_ARCHIVED",
                    clock.now
                );

        const updated = await updateListingRecord(
            tx,
            listingId,
            {
                status,
                updatedAt: clock.now,
            }
        );

        return success({
            listing: await toDetailWithRating(tx, updated),
            rejectedPendingCount,
        });
    });

    return unwrap(outcome);
}