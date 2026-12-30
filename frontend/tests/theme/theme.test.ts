import {
    describe,
    it,
    expect,
    vi,
    afterEach,
} from "vitest";

import {
    DEFAULT_THEME,
    THEME_STORAGE_KEY,
    applyTheme,
    persistTheme,
    readStoredTheme,
    resolveTheme,
    toggleThemeValue,
} from "../../src/features/theme/theme";

function createStorageMock() {
    const store = new Map<string, string>();
    return {
        getItem: vi.fn((key: string) => store.get(key) ?? null),
        setItem: vi.fn((key: string, value: string) => {
            store.set(key, value);
        }),
    };
}

function createDocumentMock() {
    const classes = new Set<string>();
    const style = { colorScheme: "" };
    return {
        documentElement: {
            classList: {
                add: (cls: string) => classes.add(cls),
                remove: (cls: string) => classes.delete(cls),
                contains: (cls: string) => classes.has(cls),
            },
            style,
        },
        classes,
        style,
    };
}

describe("Theme utilities", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("defaults to dark theme and validates stored values strictly", () => {
        expect(DEFAULT_THEME).toBe("dark");
        expect(resolveTheme("light")).toBe("light");
        expect(resolveTheme("dark")).toBe("dark");
        expect(resolveTheme("system")).toBe("dark");
        expect(resolveTheme("")).toBe("dark");
        expect(resolveTheme(null)).toBe("dark");
        expect(resolveTheme(undefined)).toBe("dark");
        expect(resolveTheme("invalid")).toBe("dark");
    });

    it("toggles cleanly between dark and light", () => {
        expect(toggleThemeValue("dark")).toBe("light");
        expect(toggleThemeValue("light")).toBe("dark");
    });

    it("persists and reads theme preference using localStorage", () => {
        const storage = createStorageMock();
        vi.stubGlobal("localStorage", storage);

        expect(readStoredTheme()).toBe("dark");

        persistTheme("light");
        expect(storage.setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, "light");
        expect(readStoredTheme()).toBe("light");

        persistTheme("dark");
        expect(readStoredTheme()).toBe("dark");
    });

    it("falls back safely when localStorage is unavailable or throws", () => {
        vi.stubGlobal("localStorage", undefined);
        expect(readStoredTheme()).toBe("dark");
        expect(() => persistTheme("light")).not.toThrow();

        vi.stubGlobal("localStorage", {
            getItem: () => {
                throw new Error("Blocked");
            },
            setItem: () => {
                throw new Error("Blocked");
            },
        });
        expect(readStoredTheme()).toBe("dark");
        expect(() => persistTheme("light")).not.toThrow();
    });

    it("applies dark class and native colorScheme to documentElement", () => {
        const doc = createDocumentMock();
        vi.stubGlobal("document", doc);

        applyTheme("dark");
        expect(doc.classes.has("dark")).toBe(true);
        expect(doc.style.colorScheme).toBe("dark");

        applyTheme("light");
        expect(doc.classes.has("dark")).toBe(false);
        expect(doc.style.colorScheme).toBe("light");
    });
});
