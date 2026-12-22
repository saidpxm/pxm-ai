# PXM AI — design system

The system is Swiss/architectural minimalism: flat surfaces, crisp 1px structure, one accent, generous space, and type that carries the hierarchy.

## Hard rules

- **No gradients.** Not in backgrounds, borders, bars, buttons, text, charts, or logos.
- **No glassmorphism.** No `backdrop-filter`, translucent panels, or blur.
- **No glow or orbs.** No colored `box-shadow` halos, no ambient radial backgrounds.
- **No mesh, noise, or particle decoration.**
- **Flat fills only.** Charts and bars use solid colors.
- **One accent per theme.** Violet in dark and light, white in terminal with green reserved for status.
- **1px borders do the structural work.** Cards separate from the page with a border, not a shadow.
- **Shadows only on floating overlays** (command palette, mobile menu), where they communicate elevation.

## Themes

The theme is stored in `localStorage["pxm-theme"]`, applied as `data-theme` on `<html>`, and set before first paint. Token definitions live in `packages/design-tokens/src/tokens.css`.

### Obsidian Matte — default dark

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#09090B` | Page background |
| `--bg-elevated` | `#0D0D10` | Alternate sections, table heads, insets |
| `--card` | `#121215` | Cards and panels |
| `--card-hover` | `#17171B` | Row and control hover |
| `--text` | `#FAFAFA` | Primary text |
| `--text-secondary` | `#A1A1AA` | Body copy, labels |
| `--text-tertiary` | `#71717A` | Kickers, metadata |
| `--border` | `#27272A` | Structural borders |
| `--border-strong` | `#3F3F46` | Emphasis borders, secondary buttons |
| `--accent` | `#8B5CF6` | PXM violet: primary buttons, active tab top edge, PXM bars |
| `--accent-hover` | `#7C3AED` | Primary button hover |
| `--accent-soft` | `#1B1428` | Highlighted PXM column |
| `--accent-soft-border` | `#3B2A58` | PXM column edge, primary code block |
| `--success` | `#22C55E` | Live status dot |
| `--warning` | `#F59E0B` | Caution notes |
| `--bar-primary` | `#8B5CF6` | PXM bar fill |
| `--bar-secondary` | `#52525B` | Qwen3-1.7B bar fill |
| `--bar-tertiary` | `#A1A1AA` | Qwen3-4B-2507 bar fill |

### Paper Daylight — clean light

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#FAFAFA` | Page background |
| `--bg-elevated` | `#F4F4F5` | Alternate sections, table heads |
| `--card` | `#FFFFFF` | Cards and panels |
| `--text` | `#18181B` | Primary text |
| `--text-secondary` | `#52525B` | Body copy |
| `--text-tertiary` | `#71717A` | Kickers, metadata |
| `--border` | `#E4E4E7` | Structural borders |
| `--border-strong` | `#C4C4CC` | Emphasis borders |
| `--accent` | `#6D28D9` | Accent |
| `--accent-hover` | `#5B21B6` | Primary button hover |
| `--accent-soft` | `#F3EEFC` | Highlighted PXM column |
| `--bar-primary` | `#6D28D9` | PXM bar fill |
| `--bar-secondary` | `#A1A1AA` | Qwen3-1.7B bar fill |
| `--bar-tertiary` | `#D4D4D8` | Qwen3-4B-2507 bar fill |

### Terminal Monochrome — high contrast

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#000000` | Page background |
| `--card` | `#000000` | Cards, separated by borders |
| `--bg-elevated` | `#050505` | Alternate sections |
| `--text` | `#FFFFFF` | Primary text |
| `--text-secondary` | `#B4B4B4` | Body copy |
| `--text-tertiary` | `#7A7A7A` | Kickers, metadata |
| `--border` | `#2E2E2E` | Structural borders |
| `--border-strong` | `#FFFFFF` | Emphasis borders |
| `--border-accent` | `#22C55E` | Active theme control |
| `--accent` | `#FFFFFF` | Primary buttons, PXM bars |
| `--success` | `#22C55E` | Status indicators |
| `--focus-ring` | `#22C55E` | Keyboard focus |

## Typography

| Role | Family | Notes |
| --- | --- | --- |
| Interface and prose | Inter (`--font-sans`) | Self-hosted via `next/font/google`; weights 400–700 |
| Commands, specs, labels, code | JetBrains Mono (`--font-mono`) | Self-hosted; ligatures disabled on `.mono` |

Scale (base values in `tokens.css`):

- `--text-xs` 11px, `--text-sm` 13px, `--text-base` 15px
- `--text-lg` 17px, `--text-xl` 22px
- `--text-2xl` 32px, `--text-3xl` 48px, `--text-4xl` 68px
- Hero `h1`: `clamp(2.75rem, 6vw, 4.5rem)`, weight 640, line-height 0.98, tracking −0.048em
- Section `h2`: `clamp(2rem, 3.6vw, 2.75rem)`, weight 620, line-height 1.04, tracking −0.038em
- Mono kickers: 10–11px, uppercase, tracking 0.06–0.09em

## Spacing and layout

- Content max width: 1180px plus 24px gutters (16px under 620px).
- Header height: 64px desktop, 56px mobile, sticky, solid page background.
- Section rhythm: 92px vertical desktop, 64px mobile.
- Radius: 4px small controls, 6px inputs/buttons, 8px cards, 10px large shells.
- Standard card: `background: var(--card); border: 1px solid var(--border); border-radius: 8px;`
- Bar tracks: 7px high, 1px radius, solid fill, 0–100 scale, values printed at the right.

## Logo

PXM mark: a violet blade beside a diamond-cut octagonal ring, tight 682×973 viewBox:

- Ring: currentColor, clipped along the blade seam at `x=170`; right-hand corners rounded at radius 76.
- Diamond cutout: `M341 170.5 L511.5 341 L341 511.5 L170 341 Z`, cut out with `fill-rule="evenodd"`.
- Blade: accent color, `M170 28 V803 L0 973 V198 Z`.

The mark inherits colors from tokens, so it adapts to all three themes; in Terminal it collapses to a single white silhouette. It is used in the header, footer, favicon, app icon, client sidebar and Android splash screen. The app icons place the mark on the `#09090B` brand tile. No third-party logo, icon set, or screenshot is used.

## Component conventions

- **Buttons:** primary (accent fill), secondary (card fill, strong border), ghost (border only). Three sizes: default, `btn-sm`, `btn-lg`.
- **Focus:** 2px `--focus-ring` outline with 2px offset on every interactive element.
- **Status dot:** 7px circle; neutral, green live, amber warning/pending. No glow rings.
- **Code blocks:** `--code-bg` fill, 1px border, mono 13px, copy button inside on the right.
- **Tables:** highlight the PXM column with `--accent-soft`, right-align numeric cells, tabular numerals.
- **Bars:** solid PXM accent, two neutral comparison tones; legend always present.
- **Motion:** color and border transitions at 120ms; `prefers-reduced-motion` disables all animation and smooth scrolling.

## Anti-patterns to reject in review

- Any `linear-gradient` or `radial-gradient`.
- `backdrop-filter`, `filter: blur`, or `rgba` panel backgrounds pretending to be glass.
- `box-shadow` with a colored blur on buttons, cards, or charts.
- More than one accent hue on a screen.
- Rounded pill cards, oversized icon circles, or decorative emoji.
- Inline HTML rendering of model output.
