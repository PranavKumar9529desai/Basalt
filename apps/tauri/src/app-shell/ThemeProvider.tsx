import {
  defaultThemeId,
  type ThemeId,
  type ThemeMeta,
  themes,
} from "@workspace/theme/manifest";
import type React from "react";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { setSetting, useSetting } from "../features/settings";

type ThemeContextValue = {
  themeId: ThemeId;
  setTheme: (id: ThemeId) => void;
  themes: ThemeMeta[];
};

const STORAGE_KEY = "basalt.theme";
const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

/**
 * Eager theme resolution — runs once at module load, BEFORE React mounts, so
 * the very first render already carries the stored/system theme. Reading it in
 * a useEffect would apply the theme AFTER the first paint (flash of the wrong
 * theme); reading it here makes the first-render state correct by construction.
 * Falls back: stored theme → system colour-scheme preference → default.
 */
function resolveInitialTheme(): ThemeId {
  const stored = window.localStorage.getItem(STORAGE_KEY) as ThemeId | null;
  if (stored && themes.some((t) => t.id === stored)) return stored;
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
  const storeTheme = useSetting("theme");

  const [themeId, setThemeId] = useState<ThemeId>(initialThemeId);

  /**
   * Step 1: when the settings store hydrates from the Rust boot result,
   * override the local state if the backend value differs. Guarded on
   * inequality: an unconditional set re-renders every store write (even
   * our own Step-2 echo), and with a non-canonical store value the two
   * steps ping-pong forever (maximum update depth).
   */
  useEffect(() => {
    if (
      storeTheme &&
      storeTheme !== themeId &&
      themes.some((t) => t.id === storeTheme)
    ) {
      setThemeId(storeTheme as ThemeId);
    }
  }, [storeTheme, themeId]);

  /**
   * Step 2: whenever themeId changes, sync it everywhere —
   * DOM attribute (for CSS), localStorage (for next cold start),
   * and the Rust backend (durable persistence via settings store).
   * useLayoutEffect: the attribute must be set BEFORE the browser paints
   * (same principle as Boot.tsx initSettings) or the first frame renders
   * with a stale/wrong theme.
   */
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-theme", themeId);
    window.localStorage.setItem(STORAGE_KEY, themeId);
    if (storeTheme !== themeId) setSetting("theme", themeId);
  }, [themeId, storeTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId,
      setTheme: (id) => setThemeId(id),
      themes,
    }),
    [themeId],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
