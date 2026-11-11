import {
  defaultThemeId,
  type ThemeId,
  type ThemeMeta,
  themes,
} from "@workspace/theme/manifest";
import { applyThemeAttributes } from "@workspace/ui/lib/theme";
import type React from "react";
import { createContext, useLayoutEffect, useMemo } from "react";
import {
  applyContrastLevel,
  setSetting,
  useSetting,
} from "../features/settings";

type ThemeContextValue = {
  themeId: ThemeId;
  setTheme: (id: ThemeId) => void;
  themes: ThemeMeta[];
};

const STORAGE_KEY = "basalt.theme";
const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

/**
 * Eager theme resolution — reads the attribute already stamped on
 * document.documentElement by index.html or falls back to system / default.
 */
function resolveInitialTheme(): ThemeId {
  const docTheme =
    typeof document !== "undefined"
      ? (document.documentElement.getAttribute("data-theme") as ThemeId | null)
      : null;
  if (docTheme && themes.some((t) => t.id === docTheme)) return docTheme;
  const prefersDark = window.matchMedia?.(
    "(prefers-color-scheme: dark)",
  ).matches;
  if (prefersDark && themes.some((t) => t.mode === "dark")) {
    return "dark" as ThemeId;
  }
  return defaultThemeId;
}
const initialThemeId = resolveInitialTheme();

/**
 * ThemeProvider — manages the active theme for the entire app.
 * ## Data flow — initialization
 *
 * 1. **Eager module-scope read** (`resolveInitialTheme`) — runs once at
 *    module load, before React mounts, so the very first render already
 *    carries the stored/system theme. No effect needed; no flash.
 *
 * 2. **Settings store** (reactive) — `useSetting("theme")` subscribes to
 *    the Zustand settings store.  When `initSettings()` runs (in Boot's
 *    useLayoutEffect, before first paint), the store updates and this
 *    component re-renders with the authoritative backend value — still
 *    before paint.
 *
 * 3. **Sync to DOM** — the winning value is written to
 *    `document.documentElement.dataset.theme` in a useLayoutEffect so CSS
 *    custom properties cascade correctly on the first painted frame.
 *
 * ## Data flow — user changes theme
 *
 *   setTheme(id)
 *     → update React state (re-render consumers)
 *     → setSetting("theme", id) → updates settings store + config.json
 *     → localStorage.setItem  → keeps the fast cache in sync
 */
interface ThemeProviderProps {
  children: React.ReactNode;
}

/**
 * Provides the current theme ID and a setter to child components.
 *
 * The initial theme is resolved eagerly at module load (`initialThemeId`),
 * so the first render is already correct — no flash of the wrong theme.
 * Hydration then has two steps (see module docstring):
 * 1. Settings store (reactive, backed by Rust config.json)
 * 2. Sync to DOM `data-theme` attribute (useLayoutEffect — before paint)
 */
export const ThemeProvider: React.FC<ThemeProviderProps> = ({ children }) => {
  // Single source of truth: the settings store. The old local `themeId`
  // state + two sync effects ping-ponged with the store (each side
  // "correcting" the other on every render → maximum update depth).
  // Deriving here keeps DOM/localStorage in sync without writing back.
  const storeTheme = useSetting("theme");
  const contrastLevel = Number(useSetting("themeContrast") ?? 0);
  const themeId: ThemeId =
    storeTheme && themes.some((t) => t.id === storeTheme)
      ? (storeTheme as ThemeId)
      : initialThemeId;
  useLayoutEffect(() => {
    applyThemeAttributes(document.documentElement, themeId);
    applyContrastLevel(themeId, contrastLevel);
    try {
      window.localStorage.setItem(STORAGE_KEY, themeId);
    } catch {
      /* ignore storage quota/security errors */
    }
    // Dynamic import keeps heavy editor chunk out of root entry (CONVENTIONS.md §2.5)
    // Clearing the diagram caches only matters when an editor is mounted. Testing
    // the DOM keeps the editor barrel — and the diagram runtime it carries —
    // out of the boot path, where it cost ~19 MB of retained script source.
    if (!document.querySelector(".cm-editor")) return;
    void import("@workspace/editor").then((m) => {
      m.clearMermaidCache();
      m.clearMathCache();
      // Diagram appearance is not in the editor state, so every pane rebuilds
      // on this event and remounts its diagrams under the new theme.
      document.dispatchEvent(new Event(m.MERMAID_APPEARANCE_EVENT));
    });
  }, [themeId, contrastLevel]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId,
      setTheme: (id) => setSetting("theme", id),
      themes,
    }),
    [themeId],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
};

