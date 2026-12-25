import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";

import type { ReactNode } from "react";

import {
    AuthContext,
    type AuthState,
} from "./auth-context";

import {
    restoreSession,
    logoutSession,
    updateProfile,
    subscribeAuthEvents,
} from "./auth-client";

import type {
    UpdateProfileInput,
} from "./auth.types";

export function AuthProvider({
    children,
}: {
    children: ReactNode;
}) {
    const [state, setState] = useState<AuthState>({
        status: "loading",
    });

    const revision = useRef(0);

    const restore = useCallback(async () => {
        const currentRevision = ++revision.current;

        setState({ status: "loading" });

        try {
            const user = await restoreSession();

            if (revision.current !== currentRevision) {
                return;
            }

            setState(
                user
                    ? { status: "authenticated", user }
                    : { status: "guest" }
            );
        } catch {
            if (revision.current === currentRevision) {
                setState({
                    status: "error",
                    message: "Unable to restore your session.",
                    operation: "restore",
                });
            }
        }
    }, []);

    useEffect(() => {
        const unsubscribe = subscribeAuthEvents((event) => {
            if (event === "session-ended") {
                revision.current++;
                setState({ status: "guest" });
            }
        });

        void restore();

        return () => {
            revision.current++;
            unsubscribe();
        };
    }, [restore]);

    async function logout(): Promise<void> {
        revision.current++;

        try {
            await logoutSession();

            setState({ status: "guest" });
        } catch {
            setState({
                status: "error",
                message:
                    "Logout could not be confirmed. Please retry.",
                operation: "logout",
            });
        }
    }

    async function updateMyProfile(
        input: UpdateProfileInput
    ) {
        const currentRevision = revision.current;

        const user = await updateProfile(input);

        if (revision.current === currentRevision) {
            setState({
                status: "authenticated",
                user,
            });
        }

        return user;
    }

    return (
        <AuthContext.Provider
            value={{
                state,
                restore,
                logout,
                updateMyProfile,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}