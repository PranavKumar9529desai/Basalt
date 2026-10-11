import { themeMode } from "@workspace/theme/manifest";

/**
 * Write the theme attribute pair (`data-theme` + `data-theme-mode`) onto an
 * element. The single writer for every themed surface: the document element
 * (ThemeProvider and live preview), the picker overlay, and its clone.
 */
export function applyThemeAttributes(el: HTMLElement, themeId: string): void {
  el.setAttribute("data-theme", themeId);
  el.dataset.themeMode = themeMode(themeId);
}
