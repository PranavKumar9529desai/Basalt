import type { ThemeId } from "@workspace/theme/manifest";
import { themes } from "@workspace/theme/manifest";
import {
  EDITOR_FONT_SIZE_BOUNDS,
  ZOOM_BOUNDS,
} from "../settings-data";
import type { SettingItemSpec, SettingOption } from "../../types";

/**
 * Appearance options specs (ADR-030 §1 (Settings Tab Registry).B / spec §5.2).
 *
 * Live application of accent/font/size/zoom happens in
 * `settings/appearance-effects.ts` (mounted in the shell) — these specs
 * only describe the controls.
 */
function themeChoices(): SettingOption[] {
  return themes.map((t) => ({
    label: t.label,
    value: t.id,
  }));
}

const ACCENT_PRESETS: readonly SettingOption[] = Object.freeze([
  { label: "Purple", value: "#7c3aed" },
  { label: "Blue", value: "#2563eb" },
  { label: "Emerald", value: "#059669" },
  { label: "Amber", value: "#d97706" },
  { label: "Rose", value: "#e11d48" },
]);

export interface AppearanceSpecsHost {
  getTheme(): string | undefined;
  openThemePreview(theme: ThemeId): void;
}

export const APPEARANCE_SPECS: readonly SettingItemSpec[] = Object.freeze([
    {
      name: "Theme picker",
      description: "Browse every palette as a full preview, then apply it.",
      type: "action",
      actionLabel: "Open picker",
      keywords: ["theme", "picker", "coverflow", "carousel", "preview"],
      onAction: () => {},
    },
    {
      key: "theme",
      name: "Base color scheme",
      description:
        "Choose between built-in light and dark themes, or open the 3D Coverflow theme picker.",
      type: "dropdown",
      get options(): SettingOption[] {
        return themeChoices();
      },
      keywords: [
        "theme",
        "color scheme",
        "dark",
        "light",
        "carousel",
        "coverflow",
        "picker",
      ],
    },
    {
      key: "themeContrast",
      name: "Text contrast",
      description:
        "Scales how far text sits from the canvas. Surfaces and accents stay as designed; higher contrast is safe, lower still clears the minimums.",
      type: "dropdown",
      options: [
        { label: "Designed", value: "0" },
        { label: "Higher", value: "0.5" },
        { label: "Highest", value: "1" },
        { label: "Lower", value: "-0.5" },
      ],
      keywords: ["contrast", "readability", "accessibility", "apca", "text"],
    },
    {
      key: "themeTransitionShape",
      name: "Theme transition animation",
      description:
        "Geometric reveal shape when switching themes (Magic UI style).",
      type: "dropdown",
      options: [
        { label: "Circle", value: "circle" },
        { label: "Square", value: "square" },
        { label: "Diamond", value: "diamond" },
        { label: "Hexagon", value: "hexagon" },
        { label: "Star", value: "star" },
        { label: "Rectangle", value: "rectangle" },
        { label: "Triangle", value: "triangle" },
      ],
      keywords: [
        "theme",
        "animation",
        "transition",
        "shape",
        "ripple",
        "reveal",
        "magicui",
      ],
    },
    {
      key: "accentColor",
      name: "Accent color",
      description: "Accent color for buttons, highlights, and active tabs.",
      type: "color",
      options: ACCENT_PRESETS,
      keywords: ["accent", "color", "highlight"],
    },
    {
      key: "writingVoice",
      name: "Writing voice",
      description:
        "Curated prose typography pairing (overridden if a custom Text font is set).",
      type: "dropdown",
      options: [
        { label: "Modern (Sans)", value: "modern" },
        { label: "Editorial (Serif)", value: "editorial" },
        { label: "Drafting (Mono)", value: "drafting" },
      ],
      keywords: [
        "voice",
        "typography",
        "serif",
        "sans",
        "mono",
        "editorial",
        "newsreader",
        "inter",
        "prose",
      ],
    },
    {
      key: "fontFamily",
      name: "Interface font",
      description: "Font used for the application interface.",
      type: "font",
      keywords: ["font", "interface", "typography"],
    },
    {
      key: "textFontFamily",
      name: "Text font",
      description:
        "Font used for note text and reading views.",
      type: "font",
      keywords: ["font", "text", "prose", "typography"],
    },
    {
      key: "monospaceFontFamily",
      name: "Monospace font",
      description: "Font used for code and other monospaced text.",
      type: "font",
      keywords: ["font", "monospace", "code", "typography"],
    },
    {
      key: "fontSize",
      name: "Font size",
      description: "Quickly adjust the base font size.",
      type: "slider",
      min: 12,
      max: 24,
      step: 1,
      keywords: ["font", "size", "zoom"],
    },
    {
      key: "editorFontSize",
      name: "Editor font size",
      description: "Font size in px for the note editor (also Ctrl+Wheel).",
      type: "slider",
      min: EDITOR_FONT_SIZE_BOUNDS.min,
      max: EDITOR_FONT_SIZE_BOUNDS.max,
      step: EDITOR_FONT_SIZE_BOUNDS.step,
      keywords: ["editor", "font", "size", "zoom"],
    },
    {
      key: "gpuPreference",
      name: "Graphics acceleration",
      description:
        'Which GPU Chromium renders with. macOS honours "Prefer discrete GPU" directly; Windows and Linux choose per app/system (Windows: Settings → Display → Graphics) because Chromium has no supported per-app override there. Takes effect after a restart.',
      type: "dropdown",
      options: [
        { label: "Automatic", value: "auto" },
        { label: "Prefer discrete GPU", value: "discrete" },
      ],
      keywords: [
        "gpu",
        "graphics",
        "acceleration",
        "nvidia",
        "performance",
        "webgl",
      ],
    },
    {
      key: "zoomLevel",
      name: "Zoom level",
      description: "Adjust the scale of the entire interface.",
      type: "slider",
      min: ZOOM_BOUNDS.min,
      max: ZOOM_BOUNDS.max,
      step: ZOOM_BOUNDS.sliderStep,
      keywords: ["zoom", "scale", "size"],
    },
]);

export function createAppearanceSpecs(
  host?: AppearanceSpecsHost,
): SettingItemSpec[] {
  return APPEARANCE_SPECS.map((spec) =>
    spec.name === "Theme picker"
      ? {
          ...spec,
          onAction: () => {
            const current = host?.getTheme() as ThemeId | undefined;
            host?.openThemePreview(current ?? "dark");
          },
        }
      : { ...spec },
  );
}

/** Static specs for search indexing and tests (drawer open is host-wired). */
