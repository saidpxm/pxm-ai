import { THEMES, THEME_META, applyTheme, readStoredTheme, storeTheme, type Theme } from "@pxm/design-tokens";
import { useCallback, useEffect, useState } from "react";

/** Theme state is shared by the topbar swatches and the Settings appearance cards. */
export function useTheme(): [Theme, (next: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => readStoredTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const choose = useCallback((next: Theme) => {
    setTheme(next);
    storeTheme(next);
    applyTheme(next);
  }, []);

  return [theme, choose];
}

export function ThemeSwitcher({ theme, onChoose }: { theme: Theme; onChoose: (next: Theme) => void }) {
  return (
    <div className="theme-switcher" role="group" aria-label="Colour theme">
      {THEMES.map((id) => {
        const meta = THEME_META[id];
        const active = theme === id;
        return (
          <button
            key={id}
            type="button"
            className="theme-swatch"
            aria-pressed={active}
            aria-label={`${meta.name}: ${meta.description}`}
            title={meta.name}
            onClick={() => onChoose(id)}
          >
            <span className="theme-swatch-dot" style={{ background: meta.swatch }} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
