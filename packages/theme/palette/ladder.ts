/**
 * The Basalt lightness ladder — the one part of a palette that is authored, not
 * derived.
 *
 * Every hue shares the same L values, so a role at a given step has the same
 * perceived lightness in every theme and therefore predictable contrast. This is
 * how EDS/Tokens Studio justify hand-set ladders ("generated lightness values did
 * not give usable state ladders"), and it is why two themes can differ entirely
 * in hue yet sit identically in the UI.
 *
 * Depth order is fixed per mode: elevation always moves *toward the light* —
 * canvas → chrome → raised → overlay — in both light and dark schemes.
 */

export interface Ladder {
  /** Editor / canvas surface. */
  canvas: number;
  /** Ribbon, side dock, tab strip, status bar. */
  chrome: number;
  /** Hover rows, dock header cells, inline code. */
  raised: number;
  /** Menus and popovers (elevation + shadow). */
  overlay: number;
  /** Structural borders. */
  border: number;
  /** Hairlines between chrome cells. */
  divider: number;
  /** Body text. */
  tPrimary: number;
  tSecondary: number;
  tMuted: number;
  tFaint: number;
}

export const LADDER: Record<"light" | "dark", Ladder> = {
  light: {
    canvas: 0.988,
    chrome: 0.962,
    raised: 0.938,
    overlay: 0.998,
    border: 0.87,
    divider: 0.92,
    tPrimary: 0.25,
    tSecondary: 0.42,
    tMuted: 0.525,
    tFaint: 0.64,
  },
  dark: {
    canvas: 0.19,
    chrome: 0.228,
    raised: 0.262,
    overlay: 0.3,
    border: 0.36,
    divider: 0.3,
    tPrimary: 0.945,
    tSecondary: 0.865,
    tMuted: 0.792,
    tFaint: 0.69,
  },
};

/**
 * Chroma budget. Surfaces carry a floor because the Gaussian envelope alone
 * collapses to zero tint at dark-surface lightness, which is what makes generic
 * dark themes look like dead grey rather than a designed hue.
 */
export const CHROMA = {
  surfaceFloor: { light: 0.006, dark: 0.008 },
  surface: 0.02,
  text: 0.012,
  accentText: 0.06,
  syntax: { light: 0.13, dark: 0.12 },
  state: 0.16,
  envelopeMean: { light: 0.6, dark: 0.7 },
} as const;

/**
 * Categorical graph series (tag/folder/cluster colour modes).
 *
 * Six evenly spaced hues, every one solved to the same APCA floor on the canvas,
 * so a bucket is identified by hue alone and no bucket is visually heavier than
 * another. Offsets start 30° off the seed hue: the series never lands on the
 * accent, which is reserved for tags, focus, and hover.
 */
export const SERIES = {
  offsets: [30, 90, 150, 210, 270, 330],
  chroma: 0.11,
  minimum: 55,
} as const;

/** Canonical hues for roles whose meaning depends on the hue staying put. */
export const ROLE_HUE = {
  success: 148,
  warning: 78,
  danger: 22,
  info: 238,
  blue: 255,
  cyan: 195,
  green: 148,
  orange: 45,
  purple: 300,
  red: 22,
  yellow: 78,
  /** Hue the syntax table is authored against; themes rotate relative to it. */
  referenceHue: 45,
  /** Syntax hues keep their relative distances but rotate with the theme. */
  syntax: {
    keyword: 330,
    string: 150,
    number: 65,
    comment: -1,
    function: 255,
    type: 40,
    variable: -2,
    operator: -3,
    atom: 65,
    property: 195,
    tag: 330,
    attribute: 78,
    punctuation: -1,
    regexp: 330,
    doc: -1,
    macro: 300,
    meta: -1,
    link: 195,
    changed: 78,
    deleted: 22,
    inserted: 148,
  },
} as const;

/**
 * Theme curation order. When two seeds resolve to the same accent family, the one
 * earlier in this list survives — the catalogue keeps the palette a user would
 * recognise, not whichever name sorts first.
 */
export const KEEP_PRIORITY: readonly string[] = [
  "dark",
  "light",
  "catppuccin-latte",
  "catppuccin-frappe",
  "catppuccin-macchiato",
  "catppuccin-mocha",
  "catppuccin",
  "nord",
  "gruvbox",
  "gruvbox-light",
  "gruvbox-dark-hard",
  "tokyo-night",
  "tokyo-night-moon",
  "tokyo-night-light",
  "dracula",
  "monokai",
  "solarized-dark",
  "solarized-light",
  "one-light",
  "everforest",
  "everforest-light",
  "kanagawa",
  "kanagawa-dragon",
  "flexoki-light",
  "ayu-dark",
  "ayu-mirage",
  "ayu-light",
  "github-dark",
  "github-light",
  "horizon-dark",
  "horizon-light",
  "matte-black",
  "miasma",
  "lumon",
  "hackerman",
  "ethereal",
  "lupine",
  "osaka-jade",
  "retro-82",
  "ristretto",
  "last-horizon",
  "solitude",
  "white",
  "vantablack",
  "obsidian-things-light",
  "obsidian-things-dark",
  "obsidian-baseline-light",
  "obsidian-baseline-dark",
  "obsidian-minimal-light",
  "obsidian-minimal-dark",
];
