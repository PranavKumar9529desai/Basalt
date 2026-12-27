import { defaultThemeId, themeMode, themes, type ThemeId, type ThemeMeta } from "@workspace/theme/manifest";

export const THEME_STORAGE_KEY = "basalt-web-theme";
export const THEME_CHANGE_EVENT = "basalt:theme-change";

const validThemeIds = new Set<string>(themes.map((t) => t.id));

export function isValidThemeId(id: string | null | undefined): id is ThemeId {
  return typeof id === "string" && validThemeIds.has(id);
}

export function getActiveThemeId(): ThemeId {
  if (typeof document === "undefined") return defaultThemeId;
  const current = document.documentElement.dataset.theme;
  return isValidThemeId(current) ? current : defaultThemeId;
}

export function getThemeMeta(id: ThemeId): ThemeMeta {
  return themes.find((t) => t.id === id) ?? themes[0];
}

export interface ApplyThemeOptions {
  origin?: { x: number; y: number } | null;
  animate?: boolean;
}

function commitTheme(id: ThemeId): void {
  const root = document.documentElement;
  const mode = themeMode(id);
  root.dataset.theme = id;
  root.dataset.themeMode = mode;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {
    // Ignore storage errors in private browsing contexts.
  }
  window.dispatchEvent(
    new CustomEvent(THEME_CHANGE_EVENT, {
      detail: { id, mode, meta: getThemeMeta(id) },
    }),
  );
}

/**
 * Switch the live Basalt theme on <html>. When `origin` is provided and the
 * browser supports View Transitions (and reduced-motion is off), performs a
 * crisp circular clip-path radial wipe from the clicked swatch.
 */
export function applyTheme(id: ThemeId, options: ApplyThemeOptions = {}): void {
  if (!isValidThemeId(id) || typeof document === "undefined") return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { ready: Promise<void> };
  };

  if (options.animate && options.origin && !reduced && typeof doc.startViewTransition === "function") {
    const { x, y } = options.origin;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    const transition = doc.startViewTransition(() => {
      commitTheme(id);
    });
    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 420,
            easing: "cubic-bezier(0.16, 1, 0.3, 1)",
            pseudoElement: "::view-transition-new(root)",
          },
        );
      })
      .catch(() => {
        // Fallback already committed inside startViewTransition callback.
      });
    return;
  }

  commitTheme(id);
}

export function detectVisitorOS(): "linux" | "macos" | "windows" {
  if (typeof navigator === "undefined") return "linux";
  const ua = `${navigator.userAgent} ${navigator.platform ?? ""}`.toLowerCase();
  if (ua.includes("mac") || ua.includes("darwin")) return "macos";
  if (ua.includes("win")) return "windows";
  return "linux";
}
