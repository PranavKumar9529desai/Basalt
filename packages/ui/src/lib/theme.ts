import { themeMode } from "@workspace/theme/manifest";

/**
 * Write the theme attribute pair (`data-theme` + `data-theme-mode`) onto an
 * element. The single writer for every themed surface: the document element
 * (ThemeProvider and live preview), the picker overlay, and its clone.
 */
export function applyThemeAttributes(el: HTMLElement, themeId: string): void {
  const mode = themeMode(themeId);
  el.setAttribute("data-theme", themeId);
  el.dataset.themeMode = mode;
  el.classList.toggle("theme-dark", mode === "dark");
  el.classList.toggle("theme-light", mode === "light");
}
