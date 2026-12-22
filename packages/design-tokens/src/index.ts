export const THEMES = ["obsidian", "paper", "terminal"] as const;

export type Theme = (typeof THEMES)[number];

export const DEFAULT_THEME: Theme = "obsidian";
export const THEME_STORAGE_KEY = "pxm-theme";

export const THEME_META: Record<
  Theme,
  { name: string; short: string; description: string; swatch: string; scheme: "dark" | "light" }
> = {
  obsidian: {
    name: "Obsidian Matte",
    short: "Obsidian",
    description: "Default dark. Near-black surfaces, crisp zinc borders, PXM violet.",
    swatch: "#09090b",
    scheme: "dark",
  },
  paper: {
    name: "Paper Daylight",
    short: "Paper",
    description: "Clean light. White cards, ink text, deep violet accent.",
    swatch: "#fafafa",
    scheme: "light",
  },
  terminal: {
    name: "Terminal Monochrome",
    short: "Terminal",
    description: "Pure black and white with green status indicators.",
    swatch: "#000000",
    scheme: "dark",
  },
};

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.setAttribute("data-theme", theme);
  root.style.colorScheme = THEME_META[theme].scheme;
}

export function readStoredTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function storeTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage can be unavailable in private contexts. The theme still applies.
  }
}
