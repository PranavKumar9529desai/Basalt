import { afterEach, describe, expect, it } from "vitest";
import {
  applyThemeBundle,
  VAULT_THEME_BUNDLE_STYLE_ID,
} from "./theme-bundle";

describe("applyThemeBundle", () => {
  afterEach(() => {
    const el = document.getElementById(VAULT_THEME_BUNDLE_STYLE_ID);
    if (el) el.remove();
  });

  it("creates a single <style> element with CSS content", () => {
    applyThemeBundle(".my-custom-snippet { color: red; }");
    const el = document.getElementById(
      VAULT_THEME_BUNDLE_STYLE_ID,
    ) as HTMLStyleElement | null;
    expect(el).not.toBeNull();
    expect(el?.textContent).toBe(".my-custom-snippet { color: red; }");
  });

  it("updates existing <style> element in place", () => {
    applyThemeBundle(".v1 { color: red; }");
    const el1 = document.getElementById(VAULT_THEME_BUNDLE_STYLE_ID);
    expect(el1?.textContent).toBe(".v1 { color: red; }");

    applyThemeBundle(".v2 { color: blue; }");
    const el2 = document.getElementById(VAULT_THEME_BUNDLE_STYLE_ID);
    expect(el2).toBe(el1);
    expect(el2?.textContent).toBe(".v2 { color: blue; }");
  });

  it("removes <style> element when passed null, undefined, or empty string", () => {
    applyThemeBundle(".initial { color: red; }");
    expect(document.getElementById(VAULT_THEME_BUNDLE_STYLE_ID)).not.toBeNull();

    applyThemeBundle(null);
    expect(document.getElementById(VAULT_THEME_BUNDLE_STYLE_ID)).toBeNull();

    applyThemeBundle(".re-created { color: green; }");
    expect(document.getElementById(VAULT_THEME_BUNDLE_STYLE_ID)).not.toBeNull();

    applyThemeBundle("   ");
    expect(document.getElementById(VAULT_THEME_BUNDLE_STYLE_ID)).toBeNull();
  });

  it("re-appends to the end of document.head if subsequent elements are added", () => {
    applyThemeBundle(".v1 { color: red; }");
    const bundleEl = document.getElementById(VAULT_THEME_BUNDLE_STYLE_ID)!;

    const laterStyle = document.createElement("style");
    document.head.appendChild(laterStyle);
    expect(bundleEl.nextElementSibling).toBe(laterStyle);

    applyThemeBundle(".v2 { color: blue; }");
    expect(document.head.lastElementChild).toBe(bundleEl);
    laterStyle.remove();
  });
});
