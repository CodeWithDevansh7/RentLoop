import { randomUUID } from "node:crypto";

import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import  prisma  from "../../../src/db/prisma.js";

import {
    createLoginSession,
} from "../../../src/modules/auth/auth.service.js";

import {
    hashRefreshToken,
} from "../../../src/modules/auth/utils/refresh-token.js";

import {
    accessTokenService,
    csrfTokenService,
} from "../../../src/modules/auth/auth.dependencies.js";

const testSubjects: string[] = [];

function createIdentity() {
    const googleSub = `test-${randomUUID()}`;

    testSubjects.push(googleSub);

    return {
        googleSub,
        email: `${googleSub}@example.com`,
        name: "RentLoop Test User",
        avatarUrl: null,
    };
}

afterEach(async () => {
    vi.restoreAllMocks();

    const users = await prisma.user.findMany({
        where: {
            googleSub: {
                in: testSubjects,
            },
        },

        select: {
            id: true,
        },
    });

    const userIds = users.map(user => user.id);

    await prisma.authSession.deleteMany({
        where: {
            userId: {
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

    testSubjects.length = 0;
});

describe("Transactional login session creation", () => {
    it("creates a user, session and initial refresh-token hash", async () => {
        const identity = createIdentity();

        const result =
            await createLoginSession(identity);

        expect(result.onboarded).toBe(false);

        const user = await prisma.user.findUniqueOrThrow({
            where: {
                googleSub: identity.googleSub,
            },
        });

        const sessions = await prisma.authSession.findMany({
            where: {
                userId: user.id,
            },
        });

        expect(sessions).toHaveLength(1);

        const session = sessions[0]!;

        expect(
            session.expiresAt.getTime() -
            session.createdAt.getTime()
        ).toBe(604_800_000);

        const refreshRecord =
            await prisma.refreshToken.findFirstOrThrow({
                where: {
                    sessionId: session.id,
                    generation: 1,
                },
            });

        expect(refreshRecord.consumedAt).toBeNull();

        expect(refreshRecord.expiresAt).toEqual(
            session.expiresAt
        );

        expect(
            Array.from(refreshRecord.tokenHash)
        ).toEqual(
            Array.from(
                hashRefreshToken(result.refreshToken)
            )
        );

        const verification =
            await accessTokenService.verifyAccessToken(
                result.accessToken
            );

        expect(verification).toMatchObject({
            status: "VALID",
            claims: {
                sub: user.id,
                sid: session.id,
            },
        });

        expect(
            csrfTokenService.verifyCsrfToken(
                session.id,
                result.csrfToken,
                result.csrfToken
            )
        ).toBe(true);
    });

    it("updates an existing user without losing onboarding data", async () => {
        const identity = createIdentity();

        await createLoginSession(identity);

        const college =
            await prisma.college.findFirstOrThrow();

        await prisma.user.update({
            where: {
                googleSub: identity.googleSub,
            },

            data: {
                collegeId: college.id,
                bio: "My original profile bio",
            },
        });

        const secondLogin = await createLoginSession({
            ...identity,

            name: "Updated Google Name",
            email: "updated@example.com",
        });

        const user = await prisma.user.findUniqueOrThrow({
            where: {
                googleSub: identity.googleSub,
            },
        });

        expect(user.name).toBe("Updated Google Name");
        expect(user.email).toBe("updated@example.com");
        expect(user.collegeId).toBe(college.id);
        expect(user.bio).toBe("My original profile bio");

        expect(secondLogin.onboarded).toBe(true);

        expect(
            await prisma.authSession.count({
                where: {
                    userId: user.id,
                },
            })
        ).toBe(2);
    });

    it("does not merge different Google subjects by email", async () => {
        const firstIdentity = createIdentity();

        const secondIdentity = {
            ...createIdentity(),
            email: firstIdentity.email,
        };

        await createLoginSession(firstIdentity);
        await createLoginSession(secondIdentity);

        const users = await prisma.user.findMany({
            where: {
                googleSub: {
                    in: [
                        firstIdentity.googleSub,
                        secondIdentity.googleSub,
                    ],
                },
            },
        });

        expect(users).toHaveLength(2);
    });

    it("rolls back login creation if token signing fails", async () => {
        const identity = createIdentity();

        vi.spyOn(
            accessTokenService,
            "signAccessToken"
        ).mockRejectedValueOnce(
            new Error("Simulated JWT signing failure")
        );

        await expect(
            createLoginSession(identity)
        ).rejects.toThrow();

        const user = await prisma.user.findUnique({
            where: {
                googleSub: identity.googleSub,
            },
        });

        expect(user).toBeNull();
    });
});