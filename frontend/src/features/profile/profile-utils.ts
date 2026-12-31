import type { UpdateProfileInput, User } from "../auth/auth.types";

export const PROFILE_LIMITS = {
    COLLEGE_NAME: 160,
    DEPARTMENT: 100,
    BIO: 500,
    GRAD_YEAR_MIN: 1900,
    GRAD_YEAR_MAX: 2200,
} as const;

const E164_PHONE_PATTERN = /^\+[1-9][0-9]{6,14}$/;

export interface ProfileFormState {
    collegeId: string;
    collegeName: string;
    customCollege: boolean;
    phone: string;
    bio: string;
    department: string;
    graduationYear: string;
}

export function createInitialProfileFormState(user: User): ProfileFormState {
    return {
        collegeId: user.college?.id ?? "",
        collegeName: "",
        customCollege: false,
        phone: user.phone ?? "",
        bio: user.bio ?? "",
        department: user.department ?? "",
        graduationYear:
            user.graduationYear !== null ? String(user.graduationYear) : "",
    };
}

export function validateProfileForm(
    form: ProfileFormState,
    requireCollege: boolean
): string | null {
    if (form.customCollege) {
        const name = form.collegeName.trim();
        if (!name && requireCollege) {
            return "Please enter your college name.";
        }
        if (name.length > PROFILE_LIMITS.COLLEGE_NAME) {
            return `College name must be at most ${PROFILE_LIMITS.COLLEGE_NAME} characters.`;
        }
    } else if (requireCollege && !form.collegeId) {
        return "Please select your college.";
    }

    const phone = form.phone.trim();
    if (phone && !E164_PHONE_PATTERN.test(phone)) {
        return "Phone number must be in E.164 format (e.g. +919876543210).";
    }

    const department = form.department.trim();
    if (department.length > PROFILE_LIMITS.DEPARTMENT) {
        return `Department must be at most ${PROFILE_LIMITS.DEPARTMENT} characters.`;
    }

    const bio = form.bio.trim();
    if (bio.length > PROFILE_LIMITS.BIO) {
        return `Bio must be at most ${PROFILE_LIMITS.BIO} characters.`;
    }

    const gradYearRaw = form.graduationYear.trim();
    if (gradYearRaw) {
        if (!/^\d{4}$/.test(gradYearRaw)) {
            return `Graduation year must be a 4-digit year between ${PROFILE_LIMITS.GRAD_YEAR_MIN} and ${PROFILE_LIMITS.GRAD_YEAR_MAX}.`;
        }

        const year = Number(gradYearRaw);
        if (
            year < PROFILE_LIMITS.GRAD_YEAR_MIN ||
            year > PROFILE_LIMITS.GRAD_YEAR_MAX
        ) {
            return `Graduation year must be between ${PROFILE_LIMITS.GRAD_YEAR_MIN} and ${PROFILE_LIMITS.GRAD_YEAR_MAX}.`;
        }
    }

    return null;
}

/**
 * Computes a changed-fields-only PATCH /users/me payload.
 * Never includes Google-managed identity fields (name, email, avatarUrl).
 * Keeps collegeId and collegeName strictly mutually exclusive.
 */
export function computeProfilePatch(
    original: User,
    form: ProfileFormState
): UpdateProfileInput {
    const patch: UpdateProfileInput = {};

    if (form.customCollege) {
        const name = form.collegeName.trim();
        if (
            name &&
            name.toLowerCase() !== (original.college?.name ?? "").toLowerCase()
        ) {
            patch.collegeName = name;
        }
    } else if (
        form.collegeId &&
        form.collegeId !== (original.college?.id ?? "")
    ) {
        patch.collegeId = form.collegeId;
    }

    const phone = form.phone.trim() || null;
    if (phone !== original.phone) {
        patch.phone = phone;
    }

    const department = form.department.trim() || null;
    if (department !== original.department) {
        patch.department = department;
    }

    const bio = form.bio.trim() || null;
    if (bio !== original.bio) {
        patch.bio = bio;
    }

    const gradYearRaw = form.graduationYear.trim();
    const graduationYear = gradYearRaw ? Number(gradYearRaw) : null;
    if (graduationYear !== original.graduationYear) {
        patch.graduationYear = graduationYear;
    }

    return patch;
}

export function hasProfileChanges(patch: UpdateProfileInput): boolean {
    return Object.keys(patch).length > 0;
}
