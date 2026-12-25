export interface College {
    id: string;
    name: string;
}

export interface User {
    id: string;
    name: string;
    email: string;
    avatarUrl: string | null;

    college: College | null;
    phone: string | null;
    bio: string | null;
    department: string | null;
    graduationYear: number | null;

    onboarded: boolean;

    createdAt: string;
    updatedAt: string;
}

export interface ApiSuccess<T> {
    success: true;
    data: T;

    meta?: {
        page: number;
        limit: number;
        hasNext: boolean;
    };
}

export interface SessionProbe {
    state: "AUTHENTICATED" | "REFRESH_REQUIRED";
    accessExpiresAt: string | null;
    sessionExpiresAt: string;
    onboarded: boolean;
}

export interface RefreshResponse {
    accessExpiresAt: string;
    sessionExpiresAt: string;
}

export interface UpdateProfileInput {
    collegeId?: string;
    collegeName?: string;
    phone?: string | null;
    bio?: string | null;
    department?: string | null;
    graduationYear?: number | null;
}