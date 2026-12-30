import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

import { Button } from "./ui/button";
import {
    applyTheme,
    persistTheme,
    readStoredTheme,
    toggleThemeValue,
    type Theme,
} from "../features/theme/theme";

export function ThemeToggle() {
    const [theme, setTheme] = useState<Theme>(() => readStoredTheme());

    useEffect(() => {
        applyTheme(theme);
    }, [theme]);

    const nextTheme = toggleThemeValue(theme);
    const label = `Switch to ${nextTheme} theme`;

    function handleToggle() {
        const updated = toggleThemeValue(theme);
        setTheme(updated);
        persistTheme(updated);
        applyTheme(updated);
    }

    return (
        <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={label}
            title={label}
            onClick={handleToggle}
        >
            {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        </Button>
    );
}
