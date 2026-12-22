"use client";

import {
  THEMES,
  THEME_META,
  applyTheme,
  readStoredTheme,
  storeTheme,
  type Theme,
} from "@pxm/design-tokens";
import { useEffect, useState } from "react";

export function ThemeSwitcher() {
  const [theme, setTheme] = useState<Theme>("obsidian");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const initial = readStoredTheme();
    setTheme(initial);
    applyTheme(initial);
    setMounted(true);
  }, []);

  function choose(next: Theme) {
    setTheme(next);
    applyTheme(next);
    storeTheme(next);
  }

  return (
    <div className="theme-switcher" role="group" aria-label="Colour theme">
      {THEMES.map((id) => {
        const meta = THEME_META[id];
        return (
          <button
            key={id}
            type="button"
            className="theme-swatch"
            data-active={mounted && theme === id}
            aria-pressed={mounted && theme === id}
            aria-label={`${meta.name}: ${meta.description}`}
            title={meta.name}
            onClick={() => choose(id)}
          >
            <span
              className="theme-swatch-dot"
              style={{ background: meta.swatch }}
              aria-hidden="true"
            />
          </button>
        );
      })}
    </div>
  );
}
