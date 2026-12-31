import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { LogOut, User as UserIcon } from "lucide-react";
import { Link } from "react-router-dom";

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
    const profileItemRef = useRef<HTMLAnchorElement | null>(null);
    const logoutItemRef = useRef<HTMLButtonElement | null>(null);
    const menuId = useId();

    const showAvatarImage =
        Boolean(user.avatarUrl) && user.avatarUrl !== failedAvatarUrl;
    const initials = getUserInitials(user.name);

    useEffect(() => {
        if (!open) {
            return;
        }

        if (user.onboarded && profileItemRef.current) {
            profileItemRef.current.focus();
        } else {
            logoutItemRef.current?.focus();
        }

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
    }, [open, user.onboarded]);

    function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        const items = [profileItemRef.current, logoutItemRef.current].filter(
            (el): el is HTMLAnchorElement | HTMLButtonElement => el !== null
        );
        if (items.length === 0) {
            return;
        }

        const currentIndex = items.indexOf(
            document.activeElement as HTMLAnchorElement | HTMLButtonElement
        );

        if (event.key === "ArrowDown") {
            event.preventDefault();
            items[(currentIndex + 1) % items.length].focus();
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            items[(currentIndex - 1 + items.length) % items.length].focus();
        } else if (event.key === "Home") {
            event.preventDefault();
            items[0].focus();
        } else if (event.key === "End") {
            event.preventDefault();
            items[items.length - 1].focus();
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

                    {user.onboarded && (
                        <Link
                            ref={profileItemRef}
                            to="/profile"
                            role="menuitem"
                            onClick={() => setOpen(false)}
                            className="mt-1 flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                        >
                            <UserIcon className="size-4 shrink-0" aria-hidden="true" />
                            <span>My Profile</span>
                        </Link>
                    )}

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
