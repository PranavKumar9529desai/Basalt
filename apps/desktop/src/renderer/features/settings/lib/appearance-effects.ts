import { useEffect, useLayoutEffect } from "react";
import { appZoom } from "@workspace/platform";
import { attachEditorWheelZoom } from "./editorWheelZoom";
import { useSetting } from "./settings-data";

/**
 * AppearanceEffects — applies Appearance settings to the live UI
 * (ADR-030 §1 (Settings Tab Registry).B / spec §5.2): accent color, font family, base font
 * size, and interface zoom.
 *
 * Mounted once in `main.tsx`. All writes target CSS custom properties
 * and inline styles on `<html>`; default values are no-ops, so the
 * current look is untouched until the user changes a setting.
 */

/** Darken/lighten a `#rrggbb` color by `percent` in (-100..100). */
function shade(hex: string, percent: number): string {
  const h = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return hex;
  const n = parseInt(h, 16);
  const amt = Math.round((percent / 100) * 255);
  const clamp = (v: number) => Math.max(0, Math.min(255, v + amt));
  const r = clamp((n >> 16) & 0xff);
  const g = clamp((n >> 8) & 0xff);
  const b = clamp(n & 0xff);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function AppearanceEffects() {
  const accentColor = useSetting("accentColor");
  const writingVoice = useSetting("writingVoice");
  const fontFamily = useSetting("fontFamily");
  const textFontFamily = useSetting("textFontFamily");
  const monospaceFontFamily = useSetting("monospaceFontFamily");
  const fontSize = useSetting("fontSize");
  const editorFontSize = useSetting("editorFontSize");
  const zoomLevel = useSetting("zoomLevel");
  // useLayoutEffect (not useEffect): these CSS custom-property writes must
  // land BEFORE the browser paints. Settings hydrate pre-paint (Boot.tsx
  // bootstrapSession in useLayoutEffect), so a useEffect here would leave the
  // first frame rendering with the default look — one-frame flash.
  useLayoutEffect(() => {
    const style = document.documentElement.style;
    if (HEX_RE.test(accentColor)) {
      style.setProperty("--sat-accent-primary", accentColor);
      style.setProperty("--sat-accent-strong", shade(accentColor, -15));
      // The caret is declared as `{accent.primary}`, but the build inlines that
      // ref into a literal, so a runtime accent override left it on the palette
      // default. Keep it bound to the user's choice.
      style.setProperty("--sat-editor-caret", accentColor);
    } else {
      style.removeProperty("--sat-accent-primary");
      style.removeProperty("--sat-accent-strong");
      style.removeProperty("--sat-editor-caret");
    }
  }, [accentColor]);

  // Empty overrides restore the theme defaults; Writing voice sets prose font
  // and line rhythm when no explicit custom `textFontFamily` override is set.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const style = root.style;
    root.dataset.writingVoice = writingVoice;

    if (fontFamily.trim()) {
      style.setProperty("--sat-font-sans", fontFamily);
    } else {
      style.removeProperty("--sat-font-sans");
    }

    if (monospaceFontFamily.trim()) {
      style.setProperty("--sat-font-mono", monospaceFontFamily);
    } else {
      style.removeProperty("--sat-font-mono");
    }

    if (textFontFamily.trim()) {
      style.setProperty("--sat-font-prose", textFontFamily);
      style.removeProperty("--sat-editor-line-height");
    } else if (writingVoice === "editorial") {
      style.setProperty("--sat-font-prose", "var(--sat-font-serif)");
      style.setProperty("--sat-editor-line-height", "1.72");
    } else if (writingVoice === "drafting") {
      style.setProperty("--sat-font-prose", "var(--sat-font-mono)");
      style.setProperty("--sat-editor-line-height", "1.68");
    } else {
      style.removeProperty("--sat-font-prose");
      style.removeProperty("--sat-editor-line-height");
    }
  }, [writingVoice, fontFamily, textFontFamily, monospaceFontFamily]);

  // Base font size: scale rem-based sizing proportionally around the
  // 14px default (root 16px today ⇔ fontSize 14 — so the default is
  // exactly the current look).
  useLayoutEffect(() => {
    document.documentElement.style.fontSize = `${(16 * fontSize) / 14}px`;
  }, [fontSize]);

  // Editor font size: drives `--sat-editor-font-size` in CodeMirror.
  useLayoutEffect(() => {
    document.documentElement.style.setProperty(
      "--sat-editor-font-size",
      `${editorFontSize}px`,
    );
  }, [editorFontSize]);

  // Interface zoom: Electron webFrame zoom factor (100% -> 1.0).
  useLayoutEffect(() => {
    appZoom.setFactor(zoomLevel / 100);
  }, [zoomLevel]);

  // Editor-only Ctrl/Cmd + MouseWheel font-size zoom.
  useEffect(() => attachEditorWheelZoom(window), []);

  return null;
}
