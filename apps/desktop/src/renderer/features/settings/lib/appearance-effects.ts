import { appZoom } from "@workspace/platform";
import { attachEditorWheelZoom } from "./editorWheelZoom";
import type { SettingsDataStore } from "./settings-data";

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

export interface AppearanceEffectsHost {
  readonly settingsData: SettingsDataStore;
  readonly settingsModal: { showZoomIndicator(label: string): void };
}

function createApplier() {
  let lastAccent = "";
  let lastZoom = -1;
  return (values: Readonly<Record<string, unknown>>): void => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const style = root.style;
    const accentColor = String(values.accentColor ?? "");
    const writingVoice = String(values.writingVoice ?? "");
    const fontFamily = String(values.fontFamily ?? "");
    const textFontFamily = String(values.textFontFamily ?? "");
    const monospaceFontFamily = String(values.monospaceFontFamily ?? "");
    const fontSize = Number(values.fontSize ?? 14);
    const editorFontSize = Number(values.editorFontSize ?? 16);
    const zoomLevel = Number(values.zoomLevel ?? 100);

    if (accentColor !== lastAccent) {
      lastAccent = accentColor;
      if (HEX_RE.test(accentColor)) {
        style.setProperty("--sat-accent-primary", accentColor);
        style.setProperty("--sat-accent-strong", shade(accentColor, -15));
        style.setProperty("--sat-editor-caret", accentColor);
      } else {
        style.removeProperty("--sat-accent-primary");
        style.removeProperty("--sat-accent-strong");
        style.removeProperty("--sat-editor-caret");
      }
    }

    root.dataset.writingVoice = writingVoice;

    if (fontFamily.trim()) style.setProperty("--sat-font-sans", fontFamily);
    else style.removeProperty("--sat-font-sans");

    if (monospaceFontFamily.trim()) style.setProperty("--sat-font-mono", monospaceFontFamily);
    else style.removeProperty("--sat-font-mono");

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

    style.fontSize = `${(16 * fontSize) / 14}px`;
    style.setProperty("--sat-editor-font-size", `${editorFontSize}px`);

    if (zoomLevel !== lastZoom) {
      lastZoom = zoomLevel;
      appZoom.setFactor(zoomLevel / 100);
    }
  };
}

/** Apply current settings immediately and subscribe to every projection change. */
export function installAppearanceEffects(host: AppearanceEffectsHost): () => void {
  const apply = createApplier();
  let disposed = false;
  const unsubscribe = host.settingsData.subscribe((values) => {
    if (disposed) return;
    apply(values);
  });
  apply(host.settingsData.getSnapshot());
  const detachWheel =
    typeof window !== "undefined" ? attachEditorWheelZoom(window, host) : () => {};
  return () => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    detachWheel();
  };
}
