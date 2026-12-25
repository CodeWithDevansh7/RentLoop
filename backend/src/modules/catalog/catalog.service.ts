import {
    searchColleges,
    findCategories,
} from "./catalog.repository.js";

import type {
    CollegeSearchInput,
} from "./catalog.validator.js";

export async function listColleges(
    input: CollegeSearchInput
) {
    const rows = await searchColleges(input);

    const hasNext = rows.length > input.limit;

    return {
        data: rows.slice(0, input.limit),

        meta: {
            page: input.page,
            limit: input.limit,
            hasNext,
        },
    };
}

export async function listCategories() {
    return findCategories();
}