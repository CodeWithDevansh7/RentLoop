import express from "express";
import helmet from "helmet";

import { fileURLToPath } from "node:url";
import { extname } from "node:path";

import { env } from "./config/env.js";

import { requestContext } from "./middleware/request-context.js";
import { notFound } from "./middleware/not-found.js";
import { errorHandler } from "./middleware/error-handler.js";
import { apiIpLimiter } from "./middleware/rate-limit.js";

import cookieParser from "cookie-parser";

import healthRoutes from "./routes/health.routes.js";
import authRoutes from "./modules/auth/auth.routes.js";
import userRoutes from "./modules/users/user.routes.js";
import catalogRoutes from "./modules/catalog/catalog.routes.js";
import listingRoutes from "./modules/listings/listing.routes.js";
import bookingRoutes from "./modules/bookings/booking.routes.js";
import dashboardRoutes from "./modules/dashboard/dashboard.routes.js";


const app = express();

const isProduction = env.NODE_ENV === "production";

app.disable("x-powered-by");
app.set("trust proxy", false);

app.use(requestContext);

app.use(helmet({
    strictTransportSecurity: isProduction
        ? { maxAge: 31536000 }
        : false,

    contentSecurityPolicy: {
        directives: {
            "img-src": [
                "'self'",
                "data:",
                "blob:",
                "https://res.cloudinary.com",
                "https://*.googleusercontent.com"
            ],

            "upgrade-insecure-requests":
                isProduction ? [] : null
        }
    }
}));

app.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
});

app.use("/api/v1", apiIpLimiter);

app.use(cookieParser());

app.use("/health", healthRoutes);

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1", catalogRoutes);
app.use("/api/v1/listings", listingRoutes);
app.use("/api/v1/bookings", bookingRoutes);
app.use("/api/v1/dashboard", dashboardRoutes);


if (isProduction) {
    const frontendDist = fileURLToPath(
        new URL("../../frontend/dist/", import.meta.url)
    );

    app.use(["/api", "/health"], notFound);

    app.use(express.static(frontendDist, {
        index: false,
        cacheControl: false
    }));

    app.get("/{*splat}", (req, res, next) => {
        if (
            extname(req.path) ||
            !req.accepts("html")
        ) {
            return next();
        }

        res.sendFile("index.html", {
            root: frontendDist,
            cacheControl: false
        });
    });
}

app.use(notFound);
app.use(errorHandler);

export default app;