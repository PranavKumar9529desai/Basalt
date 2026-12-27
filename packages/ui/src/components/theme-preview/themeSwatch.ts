import type { ThemeMeta } from "@workspace/theme/manifest";

export interface ThemePolarityGroups {
  dark: ThemeMeta[];
  light: ThemeMeta[];
  ordered: ThemeMeta[];
}

export interface ThemeSwatchSlice {
  color: string;
  flex: string;
}

export interface ThemeSpecimenColors {
  chrome: string;
  canvas: string;
  divider: string;
  ink: string;
  mutedInk: string;
  accent: string;
  accentWash: string;
  syntax: {
    keyword: string;
    string: string;
    comment: string;
  };
}

const LIGHT_ORDER: Readonly<Record<string, number>> = {
  light: 0,
  paper: 1,
  stone: 2,
  ink: 3,
};

const SPECIMEN_SURFACE_SHIFT: Readonly<Record<string, number>> = {
  paper: -0.014,
  stone: -0.028,
  espresso: -0.01,
};

function roundL(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function roundC(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Group themes by polarity (dark before light) for sequential arrow stepping:
 * - dark: Basalt (`dark`) first, then non-OLED darks, then OLED darks
 * - light: Alabaster (`light`) first, then `paper`, `stone`, `ink`, then any extras
 */
export function orderThemesByPolarity(
  themes: readonly ThemeMeta[],
): ThemePolarityGroups {
  const darkPrimary: ThemeMeta[] = [];
  const darkStandard: ThemeMeta[] = [];
  const darkOled: ThemeMeta[] = [];
  const lightKnown: ThemeMeta[] = [];
  const lightExtra: ThemeMeta[] = [];
  const other: ThemeMeta[] = [];

  for (const theme of themes) {
    if (theme.mode === "dark") {
      if (theme.id === "dark") {
        darkPrimary.push(theme);
      } else if (theme.seed?.surfaceProfile === "oled") {
        darkOled.push(theme);
      } else {
        darkStandard.push(theme);
      }
    } else if (theme.mode === "light") {
      if (theme.id in LIGHT_ORDER) {
        lightKnown.push(theme);
      } else {
        lightExtra.push(theme);
      }
    } else {
      other.push(theme);
    }
  }

  lightKnown.sort(
    (a, b) => (LIGHT_ORDER[a.id] ?? 99) - (LIGHT_ORDER[b.id] ?? 99),
  );

  const dark = [...darkPrimary, ...darkStandard, ...darkOled];
  const light = [...lightKnown, ...lightExtra];
  const ordered = [...dark, ...light, ...other];

  return { dark, light, ordered };
}

/**
 * Derive specimen colors in OKLCH directly from a theme's manifest seed,
 * matching the lightness ladder and syntax warmth shift in `@workspace/theme`.
 */
export function deriveThemeSpecimenColors(
  meta: ThemeMeta,
): ThemeSpecimenColors {
  const seed = meta.seed;
  if (!seed) {
    return {
      chrome: "var(--sat-surface-2)",
      canvas: "var(--sat-surface-1)",
      divider: "var(--sat-layout-border-subtle)",
      ink: "var(--sat-text-primary)",
      mutedInk: "var(--sat-text-muted)",
      accent: "var(--sat-accent-primary)",
      accentWash: "var(--sat-wash-accent)",
      syntax: {
        keyword: "var(--sat-syntax-keyword)",
        string: "var(--sat-syntax-string)",
        comment: "var(--sat-syntax-comment)",
      },
    };
  }

  const sHue = seed.surfaceHue ?? 260;
  const rawSurfaceChroma = seed.surfaceChroma ?? 0.005;
  const sChroma = roundC(Math.min(0.02, rawSurfaceChroma * 1.45));
  const shift = SPECIMEN_SURFACE_SHIFT[meta.id] ?? 0;
  const shiftL = (base: number): number =>
    roundL(Math.min(0.995, Math.max(0.02, base + shift)));
  const warmthShift = Math.max(-1, Math.min(1, seed.syntaxWarmth ?? 0)) * 12;
  const keywordHue = (300 + warmthShift + 720) % 360;
  const stringHue = (148 + warmthShift + 720) % 360;
  const inkChroma = roundC(Math.min(rawSurfaceChroma * 0.6, 0.006));

  if (meta.mode === "dark") {
    const isOled = seed.surfaceProfile === "oled";
    const chromeL = isOled ? 0 : shiftL(0.155);
    const canvasL = shiftL(isOled ? 0.145 : 0.195);
    const dividerL = shiftL(isOled ? 0.205 : 0.235);
    const inkL = isOled ? 0.94 : 0.925;
    const mutedL = isOled ? 0.75 : 0.742;
    const accentL = 0.72;
    const syntaxL = 0.8;
    const syntaxC = 0.105;

    return {
      chrome: `oklch(${chromeL} ${sChroma} ${sHue})`,
      canvas: `oklch(${canvasL} ${sChroma} ${sHue})`,
      divider: `oklch(${dividerL} ${sChroma} ${sHue})`,
      ink: `oklch(${inkL} ${inkChroma} ${sHue})`,
      mutedInk: `oklch(${mutedL} ${inkChroma} ${sHue})`,
      accent: `oklch(${accentL} ${seed.chroma} ${seed.hue})`,
      accentWash: `oklch(${accentL} ${seed.chroma} ${seed.hue} / 0.18)`,
      syntax: {
        keyword: `oklch(${syntaxL} ${syntaxC} ${keywordHue})`,
        string: `oklch(${syntaxL} ${syntaxC} ${stringHue})`,
        comment: `oklch(${mutedL} ${inkChroma} ${sHue})`,
      },
    };
  }

  const chromeL = shiftL(0.952);
  const canvasL = shiftL(0.985);
  const dividerL = shiftL(0.915);
  const inkL = 0.24;
  const mutedL = 0.51;
  const accentL = 0.55;
  const syntaxL = 0.4;
  const syntaxC = 0.115;

  return {
    chrome: `oklch(${chromeL} ${sChroma} ${sHue})`,
    canvas: `oklch(${canvasL} ${sChroma} ${sHue})`,
    divider: `oklch(${dividerL} ${sChroma} ${sHue})`,
    ink: `oklch(${inkL} ${inkChroma} ${sHue})`,
    mutedInk: `oklch(${mutedL} ${inkChroma} ${sHue})`,
    accent: `oklch(${accentL} ${seed.chroma} ${seed.hue})`,
    accentWash: `oklch(${accentL} ${seed.chroma} ${seed.hue} / 0.14)`,
    syntax: {
      keyword: `oklch(${syntaxL} ${syntaxC} ${keywordHue})`,
      string: `oklch(${syntaxL} ${syntaxC} ${stringHue})`,
      comment: `oklch(${mutedL} ${inkChroma} ${sHue})`,
    },
  };
}

/**
 * Canonical 4-slice proportional swatch (chrome 22%, canvas 60%, accent 12%, ink 6%)
 * shared across the splash theme picker and compact palette indicators.
 */
export function themeSwatchSlices(meta: ThemeMeta): ThemeSwatchSlice[] {
  const colors = deriveThemeSpecimenColors(meta);
  return [
    { color: colors.chrome, flex: "22" },
    { color: colors.canvas, flex: "60" },
    { color: colors.accent, flex: "12" },
    { color: colors.ink, flex: "6" },
  ];
}
