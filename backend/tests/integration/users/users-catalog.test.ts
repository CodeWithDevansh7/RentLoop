import { randomUUID } from "node:crypto";
import request from "supertest";

import {
    afterEach,
    describe,
    expect,
    it,
} from "vitest";

import app from "../../../src/app.js";
import { env } from "../../../src/config/env.js";
import  prisma  from "../../../src/db/prisma.js";

import {
    createLoginSession,
} from "../../../src/modules/auth/auth.service.js";

import {
    authCookieService,
} from "../../../src/modules/auth/auth.dependencies.js";

const subjects: string[] = [];
const collegeNames: string[] = [];

const names = authCookieService.names;

async function createTestLogin() {
    const googleSub = `test-${randomUUID()}`;

    subjects.push(googleSub);

    return createLoginSession({
        googleSub,
        email: `${googleSub}@example.com`,
        name: "Profile Test User",
        avatarUrl: null,
    });
}

type TestLogin = Awaited<
    ReturnType<typeof createTestLogin>
>;

function patchProfile(
    login: TestLogin,
    input: Record<string, unknown>
) {
    return request(app)
        .patch("/api/v1/users/me")
        .set("Origin", env.APP_ORIGIN)
        .set("X-CSRF-Token", login.csrfToken)
        .set(
            "Cookie",
            [
                `${names.access}=${login.accessToken}`,
                `${names.csrf}=${login.csrfToken}`,
            ].join("; ")
        )
        .send(input);
}

function newCollegeName() {
    const name = `Test College ${randomUUID()}`;

    collegeNames.push(name);

    return name;
}

afterEach(async () => {
    const users = await prisma.user.findMany({
        where: {
            googleSub: {
                in: subjects,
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

    await prisma.college.deleteMany({
        where: {
            name: {
                in: collegeNames,
            },
        },
    });

    subjects.length = 0;
    collegeNames.length = 0;
});

describe("User profiles and onboarding", () => {
    it("returns the authenticated private profile", async () => {
        const login = await createTestLogin();

        const response = await request(app)
            .get("/api/v1/users/me")
            .set(
                "Cookie",
                `${names.access}=${login.accessToken}`
            );

        expect(response.status).toBe(200);

        expect(response.body.data).toMatchObject({
            name: "Profile Test User",
            college: null,
            onboarded: false,
        });

        expect(response.body.data.googleSub)
            .toBeUndefined();
    });

    it("rejects unauthenticated profile access", async () => {
        const response = await request(app)
            .get("/api/v1/users/me");

        expect(response.status).toBe(401);

        expect(response.body.error.code)
            .toBe("AUTH_REQUIRED");
    });

    it("requires college selection for initial onboarding", async () => {
        const login = await createTestLogin();

        const response = await patchProfile(login, {
            bio: "My profile bio",
        });

        expect(response.status).toBe(400);
    });

    it("completes onboarding using an existing college", async () => {
        const login = await createTestLogin();

        const college =
            await prisma.college.findFirstOrThrow();

        const response = await patchProfile(login, {
            collegeId: college.id,
            department: "Computer Science",
            graduationYear: 2029,
        });

        expect(response.status).toBe(200);

        expect(response.body.data).toMatchObject({
            college: {
                id: college.id,
            },

            department: "Computer Science",
            graduationYear: 2029,
            onboarded: true,
        });
    });

    it("deduplicates college names during concurrent onboarding", async () => {
        const first = await createTestLogin();
        const second = await createTestLogin();

        const name = newCollegeName();
        const upperName = name.toUpperCase();

        collegeNames.push(upperName);

        const responses = await Promise.all([
            patchProfile(first, {
                collegeName: name,
            }),

            patchProfile(second, {
                collegeName: upperName,
            }),
        ]);

        expect(responses[0]?.status).toBe(200);
        expect(responses[1]?.status).toBe(200);

        expect(
            responses[0]?.body.data.college.id
        ).toBe(
            responses[1]?.body.data.college.id
        );

        expect(
            await prisma.college.count({
                where: {
                    name: {
                        equals: name,
                        mode: "insensitive",
                    },
                },
            })
        ).toBe(1);
    });

    it("rejects a nonexistent college", async () => {
        const login = await createTestLogin();

        const response = await patchProfile(login, {
            collegeId: randomUUID(),
        });

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe("NOT_FOUND");
    });

    it("rejects changes to Google identity fields", async () => {
        const login = await createTestLogin();

        const response = await patchProfile(login, {
            email: "changed@example.com",
        });

        expect(response.status).toBe(400);
    });

    it("rejects profile updates with invalid CSRF", async () => {
        const login = await createTestLogin();

        const response = await patchProfile(login, {
            bio: "Unauthorized profile update",
        }).set("X-CSRF-Token", "invalid");

        expect(response.status).toBe(403);

        expect(response.body.error.code)
            .toBe("CSRF_INVALID");
    });

    it("allows updating and clearing optional profile fields", async () => {
        const login = await createTestLogin();

        const college =
            await prisma.college.findFirstOrThrow();

        const first = await patchProfile(login, {
            collegeId: college.id,
            phone: "+919876543210",
            bio: "Original bio",
        });

        expect(first.status).toBe(200);

        const updated = await patchProfile(login, {
            phone: null,
            bio: null,
        });

        expect(updated.status).toBe(200);

        expect(updated.body.data).toMatchObject({
            phone: null,
            bio: null,
            onboarded: true,

            college: {
                id: college.id,
            },
        });
    });
});

describe("College and category catalog", () => {
    it("returns paginated colleges publicly", async () => {
        const response = await request(app)
            .get("/api/v1/colleges")
            .query({
                page: "1",
                limit: "1",
            });

        expect(response.status).toBe(200);
        expect(response.body.data).toHaveLength(1);

        expect(response.body.meta).toEqual({
            page: 1,
            limit: 1,
            hasNext: true,
        });
    });

    it("rejects invalid pagination", async () => {
        const response = await request(app)
            .get("/api/v1/colleges")
            .query({
                limit: "100",
            });

        expect(response.status).toBe(400);
    });

    it("searches college names with literal LIKE characters", async () => {
        const login = await createTestLogin();

        const name =
            `Test College ${randomUUID()}_%`;

        collegeNames.push(name);

        const created = await patchProfile(login, {
            collegeName: name,
        });

        expect(created.status).toBe(200);

        const response = await request(app)
            .get("/api/v1/colleges")
            .query({
                q: name.toUpperCase(),
            });

        expect(response.status).toBe(200);
        expect(response.body.data).toHaveLength(1);

        expect(response.body.data[0].name).toBe(name);
    });

    it("returns the seven seeded marketplace categories", async () => {
        const response = await request(app)
            .get("/api/v1/categories");

        expect(response.status).toBe(200);
        expect(response.body.data).toHaveLength(7);
    });
});