import { Router } from "express";

import {
    requireNoBody,
    requireNoQuery,
} from "../../middleware/request-validation.js";

import {
    getColleges,
    getCategories,
} from "./catalog.controller.js";

const router = Router();

router.get(
    "/colleges",
    requireNoBody,
    getColleges
);

router.get(
    "/categories",
    requireNoBody,
    requireNoQuery,
    getCategories
);

export default router;