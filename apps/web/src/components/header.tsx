"use client";

import { THEMES, THEME_META, applyTheme, storeTheme } from "@pxm/design-tokens";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Logo } from "./logo";
import { ThemeSwitcher } from "./theme-switcher";
import { MODEL } from "@/lib/model";
import { NAV, SITE } from "@/lib/site";

type Command = {
  id: string;
  label: string;
  group: "Navigate" | "Theme" | "Action";
  keywords: string;
  run: () => void;
};

function go(href: string) {
  window.location.href = href;
}

export function Header() {
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((value) => !value);
        return;
      }

      if (event.key === "/" && !typing && !paletteOpen) {
        event.preventDefault();
        setPaletteOpen(true);
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paletteOpen]);

  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <a className="brand" href="/" aria-label="PXM AI home">
            <Logo size={26} />
            <span className="brand-word">
              PXM<span className="brand-word-dim">AI</span>
            </span>
            <span className="brand-version mono">1.0</span>
          </a>

          <nav className="desktop-nav" aria-label="Primary">
            {NAV.map((item) => (
              <a key={item.href} href={item.href}>
                {item.label}
              </a>
            ))}
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="command-trigger"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command menu"
            >
              <span className="command-trigger-label">Command</span>
              <kbd>⌘K</kbd>
            </button>
            <ThemeSwitcher />
            <a className="btn btn-primary btn-sm header-install" href="/#install">
              Install
            </a>
            <details className="mobile-nav">
              <summary aria-label="Open menu">Menu</summary>
              <div className="mobile-nav-panel">
                {NAV.map((item) => (
                  <a key={item.href} href={item.href}>
                    {item.label}
                  </a>
                ))}
                <a href="/#install">Install PXM 1.0</a>
              </div>
            </details>
          </div>
        </div>
      </header>

      {paletteOpen ? <CommandPalette onClose={() => setPaletteOpen(false)} /> : null}
    </>
  );
}

function CommandPalette({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const commands = useMemo<Command[]>(() => {
    const navCommands: Command[] = [
      { id: "nav-model", label: "Go to Model", group: "Navigate", keywords: "specs overview", run: () => go("/#model") },
      { id: "nav-bench", label: "Go to Benchmarks", group: "Navigate", keywords: "evals scores", run: () => go("/#benchmarks") },
      { id: "nav-install", label: "Go to Install", group: "Navigate", keywords: "download ollama", run: () => go("/#install") },
      { id: "nav-docs", label: "Open Documentation", group: "Navigate", keywords: "guide manual", run: () => go("/docs") },
    ];

    const themeCommands: Command[] = THEMES.map((theme) => ({
      id: `theme-${theme}`,
      label: `Theme: ${THEME_META[theme].name}`,
      group: "Theme",
      keywords: `${theme} appearance colour`,
      run: () => {
        applyTheme(theme);
        storeTheme(theme);
      },
    }));

    const actionCommands: Command[] = [
      {
        id: "copy-ollama",
        label: `Copy “${MODEL.ollamaCommand}”`,
        group: "Action",
        keywords: "clipboard command terminal",
        run: () => {
          void navigator.clipboard?.writeText(MODEL.ollamaCommand);
        },
      },
      {
        id: "open-instagram",
        label: "Open PXM AI on Instagram",
        group: "Action",
        keywords: "social instagram pxm",
        run: () => go(SITE.instagram),
      },
    ];

    return [...navCommands, ...themeCommands, ...actionCommands];
  }, []);

  const filtered = useMemo(() => {
    const value = query.trim().toLowerCase();
    if (!value) return commands;
    return commands.filter((command) =>
      `${command.label} ${command.group} ${command.keywords}`.toLowerCase().includes(value),
    );
  }, [commands, query]);

  useEffect(() => {
    inputRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const execute = useCallback(
    (command: Command | undefined) => {
      if (!command) return;
      command.run();
      onClose();
    },
    [onClose],
  );

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((value) => Math.min(value + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((value) => Math.max(value - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      execute(filtered[active]);
    }
  }

  return (
    <div
      className="palette-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command menu"
        onKeyDown={onKeyDown}
      >
        <div className="palette-input-row">
          <span className="palette-prompt mono" aria-hidden="true">
            &gt;
          </span>
          <input
            ref={inputRef}
            className="palette-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search commands, sections, themes…"
            aria-label="Search commands"
            autoComplete="off"
            spellCheck={false}
          />
          <kbd>Esc</kbd>
        </div>

        <ul className="palette-list" ref={listRef} role="listbox" aria-label="Commands">
          {filtered.length === 0 ? (
            <li className="palette-empty">No command matches “{query}”.</li>
          ) : (
            filtered.map((command, index) => (
              <li
                key={command.id}
                role="option"
                aria-selected={index === active}
                data-index={index}
                data-active={index === active}
                onMouseEnter={() => setActive(index)}
                onClick={() => execute(command)}
              >
                <span>{command.label}</span>
                <span className="palette-group mono">{command.group}</span>
              </li>
            ))
          )}
        </ul>

        <div className="palette-footer mono">
          <span>↑↓ navigate</span>
          <span>↵ run</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}
