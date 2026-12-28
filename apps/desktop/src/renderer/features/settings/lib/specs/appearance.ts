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
const ACCENT_PRESETS: readonly SettingOption[] = Object.freeze([
  { label: "Purple", value: "#7c3aed" },
  { label: "Blue", value: "#2563eb" },
  { label: "Emerald", value: "#059669" },
  { label: "Amber", value: "#d97706" },
  { label: "Rose", value: "#e11d48" },
]);

export const APPEARANCE_SPECS: readonly SettingItemSpec[] = Object.freeze([
    {
      key: "theme",
      name: "Theme",
      description: "Color scheme selected through the theme picker.",
      type: "text",
      hidden: true,
      keywords: ["theme", "palette", "dark", "light"],
    },
    {
      key: "themeTransitionShape",
      name: "Theme transition shape",
      description:
        "Geometry used when animating between themes, chosen in the theme picker.",
      type: "text",
      hidden: true,
      keywords: ["theme", "transition", "animation", "shape"],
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
      keywords: [
        "contrast",
        "readability",
        "accessibility",
        "apca",
        "text",
        "theme",
        "palette",
        "dark",
        "light",
        "color scheme",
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

export function createAppearanceSpecs(): SettingItemSpec[] {
  return APPEARANCE_SPECS.map((spec) => ({ ...spec }));
}

/** Static specs for search indexing and tests (drawer open is host-wired). */
