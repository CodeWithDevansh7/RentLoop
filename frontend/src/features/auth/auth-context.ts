import { createContext } from "react";

import type {
    User,
    UpdateProfileInput,
} from "./auth.types";

export type AuthState =
    | { status: "loading" }
    | { status: "guest" }
    | { status: "authenticated"; user: User }
    | {
        status: "error";
        message: string;
        operation: "restore" | "logout";
    };

export interface AuthContextValue {
    state: AuthState;

    restore: () => Promise<void>;

    logout: () => Promise<void>;

    updateMyProfile: (
        input: UpdateProfileInput
    ) => Promise<User>;
}

export const AuthContext =
    createContext<AuthContextValue | null>(null);