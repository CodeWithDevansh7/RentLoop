import type {
    Request,
    Response,
} from "express";

import {
    getAuthContext,
} from "../auth/middleware/authenticate.middleware.js";

import {
    validateInput,
} from "../../utils/validate-input.js";

import {
    updateProfileSchema,
} from "./user.validator.js";

import {
    getMyProfile,
    updateMyProfile,
} from "./user.service.js";

export async function getMe(
    _req: Request,
    res: Response
): Promise<void> {
    const { userId } = getAuthContext(res);

    const profile = await getMyProfile(userId);

    res.status(200).json({
        success: true,
        data: profile,
    });
}

export async function updateMe(
    req: Request,
    res: Response
): Promise<void> {
    const { userId } = getAuthContext(res);

    const input = validateInput(
        updateProfileSchema,
        req.body,
        "body"
    );

    const profile = await updateMyProfile(
        userId,
        input
    );

    res.status(200).json({
        success: true,
        data: profile,
    });
}