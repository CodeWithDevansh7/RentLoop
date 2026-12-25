import type {
    Request,
    Response,
} from "express";

import {
    validateInput,
} from "../../utils/validate-input.js";

import {
    collegeSearchSchema,
} from "./catalog.validator.js";

import {
    listColleges,
    listCategories,
} from "./catalog.service.js";

export async function getColleges(
    req: Request,
    res: Response
): Promise<void> {
    const input = validateInput(
        collegeSearchSchema,
        req.query,
        "query"
    );

    const result = await listColleges(input);

    res.status(200).json({
        success: true,
        data: result.data,
        meta: result.meta,
    });
}

export async function getCategories(
    _req: Request,
    res: Response
): Promise<void> {
    const categories = await listCategories();

    res.status(200).json({
        success: true,
        data: categories,
    });
}