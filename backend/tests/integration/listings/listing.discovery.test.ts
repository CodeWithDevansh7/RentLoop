import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it,
} from "vitest";

import { randomUUID } from "node:crypto";
import request from "supertest";

import app from "../../../src/app.js";
import prisma from "../../../src/db/prisma.js";

import {
    browseListings,
    getPublicListing,
    getMyListings,
} from "../../../src/modules/listings/listing.service.js";

import {
    browseListingsQuerySchema,
    myListingsQuerySchema,
} from "../../../src/modules/listings/listing.validators.js";

import {
    readDatabaseClock,
} from "../../../src/modules/listings/listing.transaction.js";

import {
    authCookieService,
} from "../../../src/modules/auth/auth.dependencies.js";

describe("Listing discovery", () => {
    const marker = `discovery-${randomUUID()}`;

    const collegeIds: string[] = [];
    const userIds: string[] = [];
    const listingIds: string[] = [];

    let ownerId: string;
    let collegeId: string;

    let olderId: string;
    let newerId: string;
    let pausedId: string;
    let archivedId: string;

    beforeAll(async () => {
        const collegeA = await prisma.college.create({
            data: {
                name: `${marker}-A`,
            },
        });

        collegeIds.push(collegeA.id);
        collegeId = collegeA.id;

        const collegeB = await prisma.college.create({
            data: {
                name: `${marker}-B`,
            },
        });

        collegeIds.push(collegeB.id);

        const owner = await prisma.user.create({
            data: {
                googleSub: `${marker}-owner`,
                email: `${marker}-owner@example.com`,
                name: "Listing Owner",
                collegeId: collegeA.id,
            },
        });

        userIds.push(owner.id);
        ownerId = owner.id;

        const other = await prisma.user.create({
            data: {
                googleSub: `${marker}-other`,
                email: `${marker}-other@example.com`,
                name: "Other User",
                collegeId: collegeB.id,
            },
        });

        userIds.push(other.id);

        const category =
            await prisma.category.findUniqueOrThrow({
                where: {
                    slug: "others",
                },
            });

        async function createListing(
            label: string,
            userId: string,
            collegeId: string,
            status: string,
            dailyPrice: string,
            createdAt: Date,
        ) {
            const listing = await prisma.listing.create({
                data: {
                    ownerId: userId,
                    collegeId,
                    categoryId: category.id,
                    title: `${marker} ${label}`,
                    description: "Test listing",
                    condition: "GOOD",
                    dailyPrice,
                    preferredPickupLocation: "Library",
                    maxRentalDays: 7,
                    status,
                    createdAt,

                    images: {
                        create: {
                            position: 1,
                            imageUrl:
                                "https://res.cloudinary.com/test/image/upload/item.webp",
                            cloudinaryPublicId:
                                `${marker}/${label}`,
                        },
                    },
                },
            });

            listingIds.push(listing.id);

            return listing.id;
        }

        olderId = await createListing(
            "Calculator 100%",
            owner.id,
            collegeA.id,
            "PUBLISHED",
            "50.00",
            new Date("2025-01-01T00:00:00Z")
        );

        newerId = await createListing(
            "Camera",
            other.id,
            collegeB.id,
            "PUBLISHED",
            "20.00",
            new Date("2025-01-02T00:00:00Z")
        );

        pausedId = await createListing(
            "Paused",
            owner.id,
            collegeA.id,
            "PAUSED",
            "10.00",
            new Date("2025-01-03T00:00:00Z")
        );

        archivedId = await createListing(
            "Archived",
            owner.id,
            collegeA.id,
            "ARCHIVED",
            "10.00",
            new Date("2025-01-04T00:00:00Z")
        );
    });

    afterAll(async () => {
        await prisma.calendarClaim.deleteMany({
            where: {
                listingId: {
                    in: listingIds,
                },
            },
        });

        await prisma.listing.deleteMany({
            where: {
                id: {
                    in: listingIds,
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

        await prisma.college.deleteMany({
            where: {
                id: {
                    in: collegeIds,
                },
            },
        });
    });

    // ====================
    // Marketplace browsing
    // ====================

    it("returns only published listings, newest first", async () => {
        const result = await browseListings(
            browseListingsQuerySchema.parse({
                q: marker,
            })
        );

        expect(
            result.data.map(item => item.id)
        ).toEqual([newerId, olderId]);
    });

    it("prioritizes the authenticated user's college", async () => {
        const result = await browseListings(
            browseListingsQuerySchema.parse({
                q: marker,
            }),
            collegeId
        );

        expect(
            result.data.map(item => item.id)
        ).toEqual([olderId, newerId]);
    });

    it("uses global ordering for explicit price sorting", async () => {
        const result = await browseListings(
            browseListingsQuerySchema.parse({
                q: marker,
                sort: "price_asc",
            }),
            collegeId
        );

        expect(
            result.data.map(item => item.id)
        ).toEqual([newerId, olderId]);
    });

    // ====================
    // Search and filters
    // ====================

    it("supports literal case-insensitive search", async () => {
        const result = await browseListings(
            browseListingsQuerySchema.parse({
                q: `${marker} CALCULATOR 100%`,
            })
        );

        expect(
            result.data.map(item => item.id)
        ).toEqual([olderId]);
    });

    it("supports category, college and price filters", async () => {
        const result = await browseListings(
            browseListingsQuerySchema.parse({
                q: marker,
                collegeId,
                category: "others",
                minPrice: "40.00",
                maxPrice: "60.00",
            })
        );

        expect(
            result.data.map(item => item.id)
        ).toEqual([olderId]);
    });

    it("rejects unknown categories", async () => {
        await expect(
            browseListings(
                browseListingsQuerySchema.parse({
                    category: "nonexistent-category",
                })
            )
        ).rejects.toMatchObject({
            statusCode: 400,
            code: "VALIDATION_ERROR",
        });
    });

    // ====================
    // Pagination
    // ====================

    it("paginates using limit plus one", async () => {
        const first = await browseListings(
            browseListingsQuerySchema.parse({
                q: marker,
                page: "1",
                limit: "1",
            })
        );

        expect(first.data).toHaveLength(1);
        expect(first.meta.hasNext).toBe(true);

        const second = await browseListings(
            browseListingsQuerySchema.parse({
                q: marker,
                page: "2",
                limit: "1",
            })
        );

        expect(second.data[0]?.id).toBe(olderId);
        expect(second.meta.hasNext).toBe(false);
    });

    // ====================
    // Listing visibility
    // ====================

    it("allows only owners to view hidden listings", async () => {
        await expect(
            getPublicListing(pausedId)
        ).rejects.toMatchObject({
            statusCode: 404,
        });

        const listing = await getPublicListing(
            pausedId,
            ownerId
        );

        expect(listing.status).toBe("PAUSED");
    });

    // ====================
    // Owner listings
    // ====================

    it("returns all listing states to their owner", async () => {
        const result = await getMyListings(
            ownerId,
            myListingsQuerySchema.parse({})
        );

        expect(
            result.data.map(item => item.id)
        ).toEqual([
            archivedId,
            pausedId,
            olderId,
        ]);
    });

    it("filters owner listings by status", async () => {
        const result = await getMyListings(
            ownerId,
            myListingsQuerySchema.parse({
                status: "ARCHIVED",
            })
        );

        expect(
            result.data.map(item => item.id)
        ).toEqual([archivedId]);
    });

    // ====================
    // Availability filtering
    // ====================

    it("excludes listings with blocked requested days", async () => {
        const { today } =
            await readDatabaseClock(prisma);

        const tomorrow = new Date(
            `${today}T00:00:00.000Z`
        );

        tomorrow.setUTCDate(
            tomorrow.getUTCDate() + 1
        );

        const date = tomorrow
            .toISOString()
            .slice(0, 10);

        await prisma.calendarClaim.create({
            data: {
                listingId: olderId,
                claimDate: tomorrow,
                claimType: "BLOCK",
            },
        });

        const result = await browseListings(
            browseListingsQuerySchema.parse({
                q: marker,
                startDate: date,
                endDate: date,
            })
        );

        expect(
            result.data.map(item => item.id)
        ).toEqual([newerId]);
    });

    // ====================
    // HTTP and privacy
    // ====================

    it("does not expose private owner information", async () => {
        const response = await request(app)
            .get(`/api/v1/listings/${olderId}`)
            .expect(200);

        expect(response.body.data.owner)
            .not.toHaveProperty("email");

        expect(response.body.data.owner)
            .not.toHaveProperty("phone");

        expect(response.body.data.images[0])
            .not.toHaveProperty("cloudinaryPublicId");

        expect(response.body.data.dailyPrice)
            .toBe("50.00");
    });

    it("allows guests to browse marketplace listings", async () => {
        await request(app)
            .get("/api/v1/listings")
            .query({
                q: marker,
            })
            .expect(200);
    });

    it("treats invalid optional credentials as guest access", async () => {
        const name = authCookieService.names.access;

        const response = await request(app)
            .get("/api/v1/listings")
            .set(
                "Cookie",
                `${name}=invalid; ${name}=duplicate`
            )
            .query({
                q: marker,
            })
            .expect(200);

        expect(
            response.body.data.map(
                (item: { id: string }) => item.id
            )
        ).toEqual([newerId, olderId]);
    });

    it("requires authentication for owner listings", async () => {
        await request(app)
            .get("/api/v1/users/me/listings")
            .expect(401);
    });
});