import {
  defaultThemeId,
  type ThemeId,
  themes,
} from "@workspace/theme/manifest";
import { applyThemeAttributes } from "@workspace/ui/lib/theme";
import { applyContrastLevel } from "../features/settings/runtime";
import type { SettingsClient } from "../shared/app/SettingsClient";

const STORAGE_KEY = "basalt.theme";

function resolveInitialTheme(): ThemeId {
  const docTheme =
    typeof document !== "undefined"
      ? (document.documentElement.getAttribute("data-theme") as ThemeId | null)
      : null;
  if (docTheme && themes.some((t) => t.id === docTheme)) return docTheme;
  if (typeof window !== "undefined") {
    const prefersDark = window.matchMedia?.(
      "(prefers-color-scheme: dark)",
    ).matches;
    if (prefersDark && themes.some((t) => t.mode === "dark")) {
      return "dark" as ThemeId;
    }
  }
  return defaultThemeId;
}

const initialThemeId = resolveInitialTheme();

function applyThemeToDocument(themeId: ThemeId, contrastLevel: number): void {
  if (typeof document === "undefined") return;
  applyThemeAttributes(document.documentElement, themeId);
  applyContrastLevel(themeId, contrastLevel);
  try {
    window.localStorage.setItem(STORAGE_KEY, themeId);
  } catch {
    /* ignore storage quota/security errors */
  }
  if (!document.querySelector(".cm-editor")) return;
  void import("@workspace/editor").then((m) => {
    m.clearMermaidCache();
    m.clearMathCache();
    document.dispatchEvent(new Event(m.MERMAID_APPEARANCE_EVENT));
  });
}

function readThemeAndContrast(values: Record<string, unknown>): {
  themeId: ThemeId;
  contrastLevel: number;
} {
  const storeTheme = values.theme;
  const themeId: ThemeId =
    typeof storeTheme === "string" && themes.some((t) => t.id === storeTheme)
      ? (storeTheme as ThemeId)
      : initialThemeId;
  const contrastLevel = Number(values.themeContrast ?? 0);
  return { themeId, contrastLevel };
}

/**
 * Pure host-lifetime theme DOM synchronization driven solely by
 * `SettingsClient` (zero React, zero Zustand, zero feature UI barrels).
 */
export function startHostThemeSync(settings: SettingsClient): () => void {
  const readCurrent = () => readThemeAndContrast(settings.getAll());
  const current = readCurrent();
  applyThemeToDocument(current.themeId, current.contrastLevel);

  let lastTheme = current.themeId;
  let lastContrast = current.contrastLevel;
  return settings.onChanged(({ key }) => {
    if (key !== "theme" && key !== "themeContrast") return;
    const next = readCurrent();
    if (next.themeId === lastTheme && next.contrastLevel === lastContrast) {
      return;
    }
    lastTheme = next.themeId;
    lastContrast = next.contrastLevel;
    applyThemeToDocument(next.themeId, next.contrastLevel);
  });
}
