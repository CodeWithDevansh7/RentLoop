import { z } from "zod";

const googleIdentitySchema = z.object({
    sub: z.string()
        .min(1)
        .max(255)
        .refine(value => value.trim() === value),

    email: z.email().max(320),

    email_verified: z.literal(true),

    name: z.string().trim().min(1).max(120),

    picture: z.unknown().optional(),
});

export interface GoogleIdentity {
    googleSub: string;
    email: string;
    name: string;
    avatarUrl: string | null;
}

function validateAvatarUrl(value: unknown): string | null {
    if (
        typeof value !== "string" ||
        value.length > 2048
    ) {
        return null;
    }

    if (!URL.canParse(value)) {
        return null;
    }

    const url = new URL(value);

    if (
        url.protocol !== "https:" ||
        url.username ||
        url.password
    ) {
        return null;
    }

    return url.toString();
}

export function parseGoogleIdentity(
    claims: unknown
): GoogleIdentity | null {
    const result = googleIdentitySchema.safeParse(claims);

    if (!result.success) {
        return null;
    }

    return {
        googleSub: result.data.sub,
        email: result.data.email,
        name: result.data.name,

        avatarUrl: validateAvatarUrl(
            result.data.picture
        ),
    };
}