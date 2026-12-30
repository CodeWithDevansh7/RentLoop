export type Theme = "dark" | "light";

export const THEME_STORAGE_KEY = "rentloop-theme";
export const DEFAULT_THEME: Theme = "dark";

export function resolveTheme(value: unknown): Theme {
    return value === "light" ? "light" : DEFAULT_THEME;
}

export function toggleThemeValue(current: Theme): Theme {
    return current === "dark" ? "light" : "dark";
}

export function readStoredTheme(): Theme {
    try {
        if (typeof localStorage === "undefined") {
            return DEFAULT_THEME;
        }

        return resolveTheme(localStorage.getItem(THEME_STORAGE_KEY));
    } catch {
        return DEFAULT_THEME;
    }
}

export function persistTheme(theme: Theme): void {
    try {
        if (typeof localStorage === "undefined") {
            return;
        }

        localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
        // Ignore blocked or unavailable storage.
    }
}

export function applyTheme(theme: Theme): void {
    if (typeof document === "undefined") {
        return;
    }

    const root = document.documentElement;
    if (theme === "dark") {
        root.classList.add("dark");
    } else {
        root.classList.remove("dark");
    }
    root.style.colorScheme = theme;
}
