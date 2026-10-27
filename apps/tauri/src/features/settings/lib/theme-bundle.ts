export const VAULT_THEME_BUNDLE_STYLE_ID = "basalt-vault-theme-bundle";

/**
 * Injects or updates the pre-compiled CSS bundle (custom theme + active snippets)
 * into a single managed <style> element in document.head.
 * Passing null or empty string cleans up the tag.
 */
export function applyThemeBundle(bundleCss: string | null | undefined): void {
  if (typeof document === "undefined") return;

  let styleEl = document.getElementById(
    VAULT_THEME_BUNDLE_STYLE_ID,
  ) as HTMLStyleElement | null;
  if (!bundleCss || bundleCss.trim().length === 0) {
    if (styleEl) {
      styleEl.remove();
    }
    return;
  }
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = VAULT_THEME_BUNDLE_STYLE_ID;
    document.head.appendChild(styleEl);
  } else if (styleEl.nextElementSibling) {
    // Ensure it remains the trailing stylesheet so vault styles outrank base styles
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = bundleCss;
}
