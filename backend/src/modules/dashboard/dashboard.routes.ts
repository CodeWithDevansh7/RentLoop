import { Router } from "express";

import {
    requireAuthentication,
    requireOnboarding,
} from "../auth/middleware/authenticate.middleware.js";

import {
    requireNoQuery,
    requireNoBody,
} from "../../middleware/request-validation.js";

import {
    getDashboardController,
} from "./dashboard.controller.js";

const router = Router();

router.get(
    "/",

    requireAuthentication,
    requireOnboarding,

    requireNoQuery,
    requireNoBody,

    getDashboardController
);

export default router;