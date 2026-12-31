import { describe, it, expect } from "vitest";

import type { User } from "../../src/features/auth/auth.types";
import {
    computeProfilePatch,
    createInitialProfileFormState,
    hasProfileChanges,
    validateProfileForm,
} from "../../src/features/profile/profile-utils";

const baseUser: User = {
    id: "user-1",
    name: "Mohit Sharma",
    email: "mohit@college.edu",
    avatarUrl: "https://example.com/avatar.jpg",
    college: { id: "col-1", name: "Delhi Technological University" },
    phone: "+919876543210",
    bio: "CS student",
    department: "Computer Science",
    graduationYear: 2027,
    onboarded: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
};

describe("Profile form validation and PATCH diffing", () => {
    it("produces an empty patch when nothing changed", () => {
        const form = createInitialProfileFormState(baseUser);
        const patch = computeProfilePatch(baseUser, form);
        expect(patch).toEqual({});
        expect(hasProfileChanges(patch)).toBe(false);
    });

    it("computes changed-fields-only PATCH and never includes Google identity fields", () => {
        const form = {
            ...createInitialProfileFormState(baseUser),
            department: "Electrical Engineering",
            graduationYear: "2028",
        };
        const patch = computeProfilePatch(baseUser, form);

        expect(patch).toEqual({
            department: "Electrical Engineering",
            graduationYear: 2028,
        });
        expect("name" in patch).toBe(false);
        expect("email" in patch).toBe(false);
        expect("avatarUrl" in patch).toBe(false);
    });

    it("keeps collegeId and collegeName strictly mutually exclusive", () => {
        const byId = computeProfilePatch(baseUser, {
            ...createInitialProfileFormState(baseUser),
            customCollege: false,
            collegeId: "col-2",
            collegeName: "Ignored Custom",
        });
        expect(byId).toEqual({ collegeId: "col-2" });

        const byName = computeProfilePatch(baseUser, {
            ...createInitialProfileFormState(baseUser),
            customCollege: true,
            collegeId: "col-2",
            collegeName: "  New Campus  ",
        });
        expect(byName).toEqual({ collegeName: "New Campus" });
    });

    it("clears optional nullable fields with null", () => {
        const patch = computeProfilePatch(baseUser, {
            ...createInitialProfileFormState(baseUser),
            phone: "   ",
            bio: "",
            department: "",
            graduationYear: "",
        });
        expect(patch).toEqual({
            phone: null,
            bio: null,
            department: null,
            graduationYear: null,
        });
    });

    it("validates phone E.164, graduation year bounds, and required college", () => {
        const baseForm = createInitialProfileFormState(baseUser);

        expect(validateProfileForm(baseForm, true)).toBeNull();
        expect(
            validateProfileForm({ ...baseForm, collegeId: "" }, true)
        ).toContain("select your college");
        expect(
            validateProfileForm(
                { ...baseForm, customCollege: true, collegeName: "  " },
                true
            )
        ).toContain("enter your college name");
        expect(
            validateProfileForm({ ...baseForm, phone: "9876543210" }, true)
        ).toContain("E.164");
        expect(
            validateProfileForm({ ...baseForm, graduationYear: "1899" }, true)
        ).toContain("1900");
        expect(
            validateProfileForm({ ...baseForm, graduationYear: "2201" }, true)
        ).toContain("2200");
    });
});
