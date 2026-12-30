import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { LogOut } from "lucide-react";

import type { User } from "../features/auth/auth.types";
import { getUserInitials } from "./nav-utils";

interface ProfileMenuProps {
    user: User;
    onLogout: () => Promise<void>;
}

export function ProfileMenu({ user, onLogout }: ProfileMenuProps) {
    const [open, setOpen] = useState(false);
    const [loggingOut, setLoggingOut] = useState(false);
    const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const logoutItemRef = useRef<HTMLButtonElement | null>(null);
    const menuId = useId();

    const showAvatarImage =
        Boolean(user.avatarUrl) && user.avatarUrl !== failedAvatarUrl;
    const initials = getUserInitials(user.name);

    useEffect(() => {
        if (!open) {
            return;
        }

        logoutItemRef.current?.focus();

        function handlePointerDown(event: PointerEvent) {
            if (
                containerRef.current &&
                !containerRef.current.contains(event.target as Node)
            ) {
                setOpen(false);
            }
        }

        function handleKeyDown(event: globalThis.KeyboardEvent) {
            if (event.key === "Escape") {
                setOpen(false);
                triggerRef.current?.focus();
            }
        }

        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);

        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [open]);

    function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (
            event.key === "ArrowDown" ||
            event.key === "ArrowUp" ||
            event.key === "Home" ||
            event.key === "End"
        ) {
            event.preventDefault();
            logoutItemRef.current?.focus();
        }
    }

    async function handleLogoutClick() {
        if (loggingOut) {
            return;
        }

        setLoggingOut(true);
        try {
            await onLogout();
        } finally {
            setLoggingOut(false);
            setOpen(false);
        }
    }

    return (
        <div ref={containerRef} className="relative shrink-0">
            <button
                ref={triggerRef}
                type="button"
                aria-label={`Account menu for ${user.name}`}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                onClick={() => setOpen((prev) => !prev)}
                className="flex size-8 items-center justify-center overflow-hidden rounded-full border border-border bg-secondary text-xs font-medium text-secondary-foreground transition-colors hover:border-foreground/30 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
                {showAvatarImage && user.avatarUrl ? (
                    <img
                        src={user.avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={() => setFailedAvatarUrl(user.avatarUrl)}
                        className="size-full object-cover"
                    />
                ) : (
                    <span aria-hidden="true">{initials}</span>
                )}
            </button>

            {open && (
                <div
                    id={menuId}
                    role="menu"
                    aria-label="Account menu"
                    onKeyDown={handleMenuKeyDown}
                    className="absolute right-0 z-50 mt-2 w-56 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
                >
                    <div className="border-b px-2.5 py-2">
                        <p className="truncate text-sm font-medium">
                            {user.name}
                        </p>
                    </div>

                    <button
                        ref={logoutItemRef}
                        type="button"
                        role="menuitem"
                        disabled={loggingOut}
                        onClick={() => void handleLogoutClick()}
                        className="mt-1 flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-destructive transition-colors hover:bg-destructive/10 focus-visible:bg-destructive/10 focus-visible:outline-none disabled:opacity-50"
                    >
                        <LogOut className="size-4 shrink-0" aria-hidden="true" />
                        <span>{loggingOut ? "Logging out..." : "Logout"}</span>
                    </button>
                </div>
            )}
        </div>
    );
}
