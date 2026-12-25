import prisma from "../../db/prisma.js";
import { AppError } from "../../utils/app-error.js";

import {
    findUserProfile,
    lockUser,
    updateUserProfile,
} from "./user.repository.js";

import {
    findCollegeById,
    upsertCollegeByName,
} from "../catalog/catalog.repository.js";

import type {
    UpdateProfileInput,
} from "./user.validator.js";

import {
    TRANSACTION_OPTIONS,
    configureTransaction,
} from "../../utils/transaction.js";

export async function getMyProfile(userId: string) {
    const profile = await findUserProfile(
        prisma,
        userId
    );

    if (!profile) {
        throw new AppError(
            401,
            "INVALID_SESSION",
            "User profile is unavailable"
        );
    }

    return profile;
}

export async function updateMyProfile(
    userId: string,
    input: UpdateProfileInput
) {
    return prisma.$transaction(
        async tx => {
            await configureTransaction(tx);

            const locked = await lockUser(tx, userId);

            if (!locked) {
                throw new AppError(
                    401,
                    "INVALID_SESSION",
                    "User profile is unavailable"
                );
            }

            const currentUser =
                await findUserProfile(tx, userId);

            if (!currentUser) {
                throw new AppError(
                    401,
                    "INVALID_SESSION",
                    "User profile is unavailable"
                );
            }

            if (
                !currentUser.onboarded &&
                input.collegeId === undefined &&
                input.collegeName === undefined
            ) {
                throw new AppError(
                    400,
                    "VALIDATION_ERROR",
                    "Select a college to complete onboarding",

                    [
                        {
                            field: "body.collegeId",
                            message:
                                "College selection is required",
                        },
                    ]
                );
            }

            let collegeId: string | undefined;

            if (input.collegeId !== undefined) {
                const college = await findCollegeById(
                    tx,
                    input.collegeId
                );

                if (!college) {
                    throw new AppError(
                        404,
                        "NOT_FOUND",
                        "College not found"
                    );
                }

                collegeId = college.id;
            }

            if (input.collegeName !== undefined) {
                const college =
                    await upsertCollegeByName(
                        tx,
                        input.collegeName
                    );

                collegeId = college.id;
            }

            return updateUserProfile(
                tx,
                userId,
                input,
                collegeId
            );
        },
        TRANSACTION_OPTIONS
    );
}