/**
 * The one highlight-color list. Obsidian stores the color as an emoji at the
 * start of the highlight (`==🔴text==`), so the palette, the toolbar, the
 * command menu and the composer all read this table — a color added here is
 * picked up everywhere and cannot drift into three half-copies.
 *
 * Pure data: it lives in the pure pocket so boot-time command declarations can
 * read it without pulling the editor runtime.
 */
export interface HighlightColor {
  readonly id: HighlightColorId;
  readonly label: string;
  /** Emoji written after the opening `==`; `""` = the theme's default color. */
  readonly marker: string;
  /** Solid dot for pickers; `""` renders a hollow dot. */
  readonly swatch: string;
}

export type HighlightColorId =
  | "default"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple";

export const HIGHLIGHT_COLORS: readonly HighlightColor[] = [
  { id: "default", label: "Default", marker: "", swatch: "" },
  // Opaque swatch roles keep dots readable on any theme: `--sat-accent-*` inks
  // are contrast-solved dark under light themes, and `--sat-highlight-*` mixes
  // are 30%-transparent text backgrounds.
  { id: "red", label: "Red", marker: "🔴", swatch: "var(--sat-swatch-red)" },
  { id: "orange", label: "Orange", marker: "🟠", swatch: "var(--sat-swatch-orange)" },
  { id: "yellow", label: "Yellow", marker: "🟡", swatch: "var(--sat-swatch-yellow)" },
  { id: "green", label: "Green", marker: "🟢", swatch: "var(--sat-swatch-green)" },
  { id: "blue", label: "Blue", marker: "🔵", swatch: "var(--sat-swatch-blue)" },
  { id: "purple", label: "Purple", marker: "🟣", swatch: "var(--sat-swatch-purple)" },
];
