import { Prisma } from "../../generated/prisma/client.js";

import type { z } from "zod";

import {
    getPaginationArgs,
} from "../../utils/pagination.js";

import type {
    CreateListingInput,
    RatingSummaryDto,
} from "./listing.types.js";

import type {
    UploadedListingImage,
} from "./listing.image-storage.js";

import {
    listingDetailSelect,
    listingSummarySelect,
} from "./listing.projections.js";

import type {
    ListingDetailRow,
    ListingSummaryRow,
} from "./listing.projections.js";

import type {
    browseListingsQuerySchema,
    myListingsQuerySchema,
} from "./listing.validators.js";

export type MarketplaceQuery =
    z.infer<typeof browseListingsQuerySchema>;

export type OwnerListingsQuery =
    z.infer<typeof myListingsQuerySchema>;

interface CreateListingRecordInput {
    ownerId: string;
    collegeId: string;
    categoryId: number;

    listing: CreateListingInput;

    images: readonly UploadedListingImage[];
}

// ====================
// Reference data
// ====================

export function findListingActor(
    db: Prisma.TransactionClient,
    userId: string,
) {
    return db.user.findUnique({
        where: {
            id: userId,
        },

        select: {
            id: true,
            collegeId: true,
        },
    });
}

export function findListingCategory(
    db: Prisma.TransactionClient,
    slug: string,
) {
    return db.category.findUnique({
        where: {
            slug,
        },

        select: {
            id: true,
        },
    });
}

// ====================
// Listing creation
// ====================

export function createListingRecord(
    tx: Prisma.TransactionClient,
    {
        ownerId,
        collegeId,
        categoryId,
        listing,
        images,
    }: CreateListingRecordInput,
): Promise<ListingDetailRow> {
    return tx.listing.create({
        data: {
            owner: {
                connect: { id: ownerId },
            },

            college: {
                connect: { id: collegeId },
            },

            category: {
                connect: { id: categoryId },
            },

            title: listing.title,
            description: listing.description,
            condition: listing.condition,

            dailyPrice: new Prisma.Decimal(
                listing.dailyPrice,
            ),

            preferredPickupLocation:
                listing.preferredPickupLocation,

            usageInstructions:
                listing.usageInstructions ?? null,

            maxRentalDays: listing.maxRentalDays,

            status: "PUBLISHED",

            images: {
                create: images.map((image, index) => ({
                    cloudinaryPublicId:
                        image.cloudinaryPublicId,

                    imageUrl: image.imageUrl,

                    position: index + 1,
                })),
            },
        },

        select: listingDetailSelect,
    });
}

// ====================
// Listing reads
// ====================

export function findListingDetail(
    db: Prisma.TransactionClient,
    listingId: string,
) {
    return db.listing.findUnique({
        where: {
            id: listingId,
        },

        select: listingDetailSelect,
    });
}

export function findListingOwnership(
    db: Prisma.TransactionClient,
    listingId: string,
) {
    return db.listing.findUnique({
        where: {
            id: listingId,
        },

        select: {
            id: true,
            ownerId: true,
            status: true,
        },
    });
}

export async function getListingRating(
    db: Prisma.TransactionClient,
    listingId: string,
) {
    const result = await db.review.aggregate({
        where: {
            booking: {
                listingId,
                status: "COMPLETED",
            },
        },

        _avg: {
            rating: true,
        },

        _count: {
            rating: true,
        },
    });

    return {
        average: result._avg.rating === null
            ? null
            : Math.round(result._avg.rating * 10) / 10,

        count: result._count.rating,
    };
}

export function updateListingRecord(
    tx: Prisma.TransactionClient,
    listingId: string,
    data: Prisma.ListingUncheckedUpdateInput,
) {
    return tx.listing.update({
        where: {
            id: listingId,
        },

        data,

        select: listingDetailSelect,
    });
}

export async function hasListingCommitment(
    tx: Prisma.TransactionClient,
    listingId: string,
): Promise<boolean> {
    const booking = await tx.booking.findFirst({
        where: {
            listingId,

            status: {
                in: ["CONFIRMED", "ACTIVE"],
            },
        },

        select: {
            id: true,
        },
    });

    return booking !== null;
}

export function findListingImageRecords(
    db: Prisma.TransactionClient,
    listingId: string,
) {
    return db.listingImage.findMany({
        where: {
            listingId,
        },

        select: {
            id: true,
            position: true,
            cloudinaryPublicId: true,
        },

        orderBy: {
            position: "asc",
        },
    });
}

export async function findMarketplaceListings(
    db: Prisma.TransactionClient,
    query: MarketplaceQuery,
    today: string,
    viewerCollegeId?: string | null,
    categoryId?: number,
): Promise<ListingSummaryRow[]> {
    const conditions = [
        Prisma.sql`l.status = 'PUBLISHED'`,
    ];

    // Search
    if (query.q) {
        conditions.push(
            Prisma.sql`
                strpos(
                    lower(l.title),
                    lower(${query.q})
                ) > 0
            `
        );
    }

    // Category
    if (categoryId !== undefined) {
        conditions.push(
            Prisma.sql`
                l.category_id = ${categoryId}
            `
        );
    }

    // College
    if (query.collegeId) {
        conditions.push(
            Prisma.sql`
                l.college_id = ${query.collegeId}::uuid
            `
        );
    }

    // Minimum price
    if (query.minPrice !== undefined) {
        conditions.push(
            Prisma.sql`
                l.daily_price >= ${query.minPrice}::numeric
            `
        );
    }

    // Maximum price
    if (query.maxPrice !== undefined) {
        conditions.push(
            Prisma.sql`
                l.daily_price <= ${query.maxPrice}::numeric
            `
        );
    }

    // Date-range availability
    if (query.startDate && query.endDate) {
        const { startDate, endDate } = query;

        conditions.push(
            Prisma.sql`
                l.max_rental_days >= (
                    ${endDate}::date -
                    ${startDate}::date + 1
                )

                AND NOT EXISTS (
                    SELECT 1
                    FROM calendar_claims c
                    LEFT JOIN bookings b
                        ON b.id = c.booking_id
                        AND b.listing_id = c.listing_id

                    WHERE c.listing_id = l.id

                        AND c.claim_date BETWEEN
                            ${startDate}::date
                            AND ${endDate}::date

                        AND (
                            c.claim_type = 'BLOCK'

                            OR b.status IN (
                                'ACTIVE',
                                'COMPLETED'
                            )

                            OR (
                                b.status = 'CONFIRMED'
                                AND b.end_date >= ${today}::date
                            )
                        )
                )
            `
        );

        // Additional restrictions if renting today
        if (startDate === today) {
            conditions.push(
                Prisma.sql`
                    NOT EXISTS (
                        SELECT 1
                        FROM bookings b

                        WHERE b.listing_id = l.id

                            AND (
                                b.status = 'ACTIVE'

                                OR (
                                    b.status = 'COMPLETED'

                                    AND b.actual_return_at >= (
                                        ${today}::date::timestamp
                                        AT TIME ZONE 'Asia/Kolkata'
                                    )

                                    AND b.actual_return_at < (
                                        (${today}::date + 1)::timestamp
                                        AT TIME ZONE 'Asia/Kolkata'
                                    )
                                )
                            )
                    )
                `
            );
        }
    }

    // Sorting
    let orderBy = Prisma.sql`
        l.created_at DESC, l.id DESC
    `;

    if (query.sort === "price_asc") {
        orderBy = Prisma.sql`
            l.daily_price ASC, l.id ASC
        `;
    } else if (query.sort === "price_desc") {
        orderBy = Prisma.sql`
            l.daily_price DESC, l.id DESC
        `;
    } else if (viewerCollegeId && !query.collegeId) {
        orderBy = Prisma.sql`
            (l.college_id = ${viewerCollegeId}::uuid) DESC,
            l.created_at DESC,
            l.id DESC
        `;
    }

    // Pagination
    const { skip, take } = getPaginationArgs(query);

    const ids = await db.$queryRaw<{ id: string }[]>`
        SELECT l.id
        FROM listings l
        WHERE ${Prisma.join(conditions, " AND ")}
        ORDER BY ${orderBy}
        LIMIT ${take}
        OFFSET ${skip}
    `;

    if (ids.length === 0) {
        return [];
    }

    // Retrieve public listing projections
    const listings = await db.listing.findMany({
        where: {
            id: {
                in: ids.map(row => row.id),
            },
        },
        select: listingSummarySelect,
    });

    // Preserve original SQL ordering
    const byId = new Map(
        listings.map(listing => [listing.id, listing])
    );

    return ids.map(({ id }) => byId.get(id)!);
}

export async function getListingRatings(
    db: Prisma.TransactionClient,
    listingIds: string[],
): Promise<Map<string, RatingSummaryDto>> {
    if (listingIds.length === 0) {
        return new Map();
    }

    const rows = await db.$queryRaw<{
        listingId: string;
        average: number;
        count: number;
    }[]>`
        SELECT
            b.listing_id AS "listingId",
            ROUND(AVG(r.rating), 1)::double precision
                AS average,
            COUNT(*)::integer AS count

        FROM reviews r

        JOIN bookings b ON b.id = r.booking_id

        WHERE b.status = 'COMPLETED'

            AND b.listing_id IN (
                ${Prisma.join(
                    listingIds.map(
                        id => Prisma.sql`${id}::uuid`
                    )
                )}
            )

        GROUP BY b.listing_id
    `;

    return new Map(
        rows.map(row => [
            row.listingId,
            {
                average: row.average,
                count: row.count,
            },
        ])
    );
}

export function findMyListings(
    db: Prisma.TransactionClient,
    userId: string,
    query: OwnerListingsQuery,
) {
    return db.listing.findMany({
        where: {
            ownerId: userId,

            ...(query.status
                ? { status: query.status }
                : {}),
        },

        orderBy: [
            { createdAt: "desc" },
            { id: "desc" },
        ],

        ...getPaginationArgs(query),

        select: listingSummarySelect,
    });
}


export function findEffectiveCalendarClaims(
    db: Prisma.TransactionClient,
    listingId: string,
    startDate: string,
    endDate: string,
    today: string,
) {
    return db.$queryRaw<{
        date: string;
        claimType: "BLOCK" | "RESERVATION";
    }[]>`
        SELECT
            c.claim_date::text AS date,
            c.claim_type AS "claimType"
        FROM calendar_claims c
        LEFT JOIN bookings b
            ON b.id = c.booking_id
            AND b.listing_id = c.listing_id
        WHERE c.listing_id = ${listingId}::uuid
            AND c.claim_date BETWEEN
                ${startDate}::date AND ${endDate}::date
            AND (
                c.claim_type = 'BLOCK'
                OR b.status IN ('ACTIVE', 'COMPLETED')
                OR (
                    b.status = 'CONFIRMED'
                    AND b.end_date >= ${today}::date
                )
            )
    `;
}


export async function getListingPhysicalAvailability(
    db: Prisma.TransactionClient,
    listingId: string,
    today: string,
) {
    const rows = await db.$queryRaw<{
        currentlyOverdue: boolean;
        hasActiveRental: boolean;
        physicallyUnavailableToday: boolean;
    }[]>`
        SELECT
            EXISTS (
                SELECT 1
                FROM bookings
                WHERE listing_id = ${listingId}::uuid
                    AND status = 'ACTIVE'
                    AND end_date < ${today}::date
            ) AS "currentlyOverdue",

            EXISTS (
                SELECT 1
                FROM bookings
                WHERE listing_id = ${listingId}::uuid
                    AND status = 'ACTIVE'
            ) AS "hasActiveRental",

            EXISTS (
                SELECT 1
                FROM bookings
                WHERE listing_id = ${listingId}::uuid
                    AND (
                        status = 'ACTIVE'
                        OR (
                            status = 'COMPLETED'
                            AND actual_return_at >= (
                                ${today}::date::timestamp
                                AT TIME ZONE 'Asia/Kolkata'
                            )
                            AND actual_return_at < (
                                (${today}::date + 1)::timestamp
                                AT TIME ZONE 'Asia/Kolkata'
                            )
                        )
                    )
            ) AS "physicallyUnavailableToday"
    `;

    return rows[0]!;
}

export function insertCalendarBlocks(
    tx: Prisma.TransactionClient,
    listingId: string,
    startDate: string,
    endDate: string,
): Promise<number> {
    return tx.$executeRaw`
        INSERT INTO calendar_claims (
            listing_id,
            claim_date,
            claim_type
        )
        SELECT
            ${listingId}::uuid,
            ${startDate}::date + days.offset_days,
            'BLOCK'
        FROM generate_series(
            0,
            ${endDate}::date - ${startDate}::date
        ) AS days(offset_days)

        WHERE NOT EXISTS (
            SELECT 1
            FROM calendar_claims c
            WHERE c.listing_id = ${listingId}::uuid
                AND c.claim_date =
                    ${startDate}::date + days.offset_days
                AND c.claim_type = 'BLOCK'
        )
    `;
}

export async function deleteCalendarBlocks(
    tx: Prisma.TransactionClient,
    listingId: string,
    startDate: string,
    endDate: string,
): Promise<number> {
    const result = await tx.calendarClaim.deleteMany({
        where: {
            listingId,
            claimType: "BLOCK",

            claimDate: {
                gte: new Date(`${startDate}T00:00:00.000Z`),
                lte: new Date(`${endDate}T00:00:00.000Z`),
            },
        },
    });

    return result.count;
}