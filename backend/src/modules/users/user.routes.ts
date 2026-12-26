import { Router } from "express";

import {
    requireAuthentication,
    requireSessionCsrf,
} from "../auth/middleware/authenticate.middleware.js";

import {
    requireTrustedOrigin,
} from "../auth/middleware/auth-request.middleware.js";

import {
    authenticatedWriteLimiter,
} from "../auth/middleware/authenticated-write-limit.middleware.js";

import {
    requireNoBody,
    requireNoQuery,
    parseJsonBody,
} from "../../middleware/request-validation.js";

import {
    getMe,
    updateMe,
} from "./user.controller.js";

const router = Router();

router.get(
    "/me",

    requireAuthentication,
    requireNoQuery,
    requireNoBody,

    getMe
);

router.patch(
    "/me",

    requireAuthentication,
    requireTrustedOrigin,
    requireSessionCsrf,

    authenticatedWriteLimiter,

    requireNoQuery,
    parseJsonBody,

    updateMe
);

export default router;