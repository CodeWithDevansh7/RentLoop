import "dotenv/config";
import { z } from "zod";

const secret = z.string().regex(/^[a-f0-9]{64}$/);

const optionalString = z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().trim().min(1).optional()
);

const envSchema = z.object({
    NODE_ENV: z.enum([
        "development",
        "test",
        "production"
    ]).default("development"),

    PORT: z.coerce.number().int().min(1).max(65535).default(5000),

    APP_ORIGIN: z.url(),

    DATABASE_URL: z.url().refine(
        (url) => /^postgres(ql)?:\/\//.test(url)
    ),

    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    GOOGLE_REDIRECT_URI: z.url(),

    ACCESS_TOKEN_SECRET: secret,
    CSRF_SECRET: secret,
    OAUTH_FLOW_SECRET: secret,
    VERIFICATION_SECRET: secret,

    CLOUDINARY_CLOUD_NAME: optionalString,
    CLOUDINARY_API_KEY: optionalString,
    CLOUDINARY_API_SECRET: optionalString,

    MAIL_API_KEY: optionalString,

    MAIL_FROM: z.preprocess(
        value => value === "" ? undefined : value,
        z.email().optional()
    )
}).superRefine((data, ctx) => {
    if (
        !URL.canParse(data.APP_ORIGIN) ||
        new URL(data.APP_ORIGIN).origin !== data.APP_ORIGIN ||
        !/^https?:\/\//.test(data.APP_ORIGIN)
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["APP_ORIGIN"],
            message: "Expected an exact HTTP or HTTPS origin"
        });
    }

    if (
        data.GOOGLE_REDIRECT_URI !==
        `${data.APP_ORIGIN}/api/v1/auth/google/callback`
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["GOOGLE_REDIRECT_URI"],
            message: "Invalid Google callback URL"
        });
    }

    const secrets = [
        data.ACCESS_TOKEN_SECRET,
        data.CSRF_SECRET,
        data.OAUTH_FLOW_SECRET,
        data.VERIFICATION_SECRET
    ];

    if (new Set(secrets).size !== secrets.length) {
        ctx.addIssue({
            code: "custom",
            path: ["ACCESS_TOKEN_SECRET"],
            message: "Security secrets must be independent"
        });
    }

    const cloudinaryCredentials = [
        data.CLOUDINARY_CLOUD_NAME,
        data.CLOUDINARY_API_KEY,
        data.CLOUDINARY_API_SECRET,
    ];

    const configuredCloudinaryCredentials =
        cloudinaryCredentials.filter(Boolean).length;

    if (
        configuredCloudinaryCredentials > 0 &&
        configuredCloudinaryCredentials !== 3
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["CLOUDINARY_CLOUD_NAME"],
            message: "Cloudinary credentials must be configured together",
        });
    }

    if (
        data.NODE_ENV === "production" &&
        configuredCloudinaryCredentials !== 3
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["CLOUDINARY_CLOUD_NAME"],
            message: "Production requires Cloudinary credentials",
        });
    }

    if (data.NODE_ENV === "production") {
        if (!data.APP_ORIGIN.startsWith("https://")) {
            ctx.addIssue({
                code: "custom",
                path: ["APP_ORIGIN"],
                message: "Production requires HTTPS"
            });
        }

        if (!data.GOOGLE_CLIENT_ID || !data.GOOGLE_CLIENT_SECRET) {
            ctx.addIssue({
                code: "custom",
                path: ["GOOGLE_CLIENT_ID"],
                message: "Production requires Google OAuth credentials"
            });
        }
    }

    if (
        Boolean(data.MAIL_API_KEY) !==
        Boolean(data.MAIL_FROM)
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["MAIL_API_KEY"],
            message: "Email credentials must be configured together"
        });
    }
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
    console.error(
        "Invalid environment configuration:",
        result.error.issues.map(issue => issue.path.join("."))
    );

    throw new Error("Environment validation failed");
}

export const env = Object.freeze(result.data);