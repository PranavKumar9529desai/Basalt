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
    canvas: 0.985,
    chrome: 0.952,
    raised: 0.918,
    overlay: 0.996,
    border: 0.885,
    divider: 0.915,
    tPrimary: 0.24,
    tSecondary: 0.42,
    tMuted: 0.51,
    tFaint: 0.63,
  },
  dark: {
    canvas: 0.195,
    chrome: 0.155,
    raised: 0.242,
    overlay: 0.228,
    border: 0.275,
    divider: 0.235,
    tPrimary: 0.925,
    tSecondary: 0.81,
    tMuted: 0.742,
    tFaint: 0.585,
  },
};

/**
 * True-black OLED dark ladder (AMOLED, Vercel, Modus).
 *
 * Chrome sits at pure #000000 (L* 0) while the writing canvas steps to
 * #0a0a0a (L* 2.74) so the ΔL* >= 2.5 depth gate and recessed-chrome polarity
 * both hold without raising the outer frame off OLED black.
 */
export const OLED_DARK_LADDER: Ladder = {
  canvas: 0.145,
  chrome: 0,
  raised: 0.215,
  overlay: 0.19,
  border: 0.255,
  divider: 0.205,
  tPrimary: 0.94,
  tSecondary: 0.83,
  tMuted: 0.75,
  tFaint: 0.59,
};

/**
 * Chroma budget. Surfaces stay near-achromatic so chrome does not look dyed in
 * the accent colour; accents and states carry the chromatic signal.
 */
export const CHROMA = {
  surfaceFloor: { light: 0.002, dark: 0.003 },
  surface: 0.009,
  text: 0.006,
  accentText: 0.06,
  syntax: { light: 0.115, dark: 0.105 },
  state: 0.15,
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
  /** Anchored syntax hues; themes nudge warmth gently (±12°) instead of rotating 360°. */
  syntax: {
    keyword: 300,
    string: 148,
    number: 58,
    comment: -1,
    function: 245,
    type: 42,
    variable: -2,
    operator: -3,
    atom: 58,
    property: 205,
    tag: 18,
    attribute: 75,
    punctuation: -1,
    regexp: 325,
    doc: -1,
    macro: 325,
    meta: -1,
    link: 205,
    changed: 75,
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
  "graphite",
  "slate",
  "espresso",
  "paper",
  "stone",
  "ink",
  "amoled",
  "vercel",
  "modus",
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
