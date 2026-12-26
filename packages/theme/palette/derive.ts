/**
 * Palette derivation — the one place a Basalt theme is turned into colours.
 *
 * A theme is a **seed** (hue + chroma + tint), never a list of hexes. Everything
 * else follows from the ladder in `ladder.ts`, which is why every theme gets the
 * same contrast behaviour and the same depth structure while keeping its own hue
 * identity. Roles that only *alias* another role (headings, tags, table headers,
 * graph nodes) are not emitted at all — they inherit through the var() chain.
 */
import { contrast } from "../color";
import { CHROMA, LADDER, OLED_DARK_LADDER, ROLE_HUE, SERIES, type Ladder } from "./ladder";
import { chromaEnvelope, lchToHex } from "./oklch";

export interface Seed {
  /** Theme accent identity hue in degrees (0–360). */
  hue: number;
  /** Peak accent chroma, 0.0–0.20 (0 for monochrome accents). */
  chroma: number;
  /**
   * Neutral atmosphere hue for surfaces and body text. Decoupled from `hue`
   * (defaults to cool stone 260°) so a warm/vibrant accent never dyes chrome.
   */
  surfaceHue?: number;
  /**
   * Explicit neutral surface chroma (0–0.014). Use 0 for pure achromatic
   * graphite/ink atmospheres; defaults to the quiet CHROMA.surface budget.
   */
  surfaceChroma?: number;
  /** Surface tint multiplier; 1 = default, restrained even on borders. */
  tint?: number;
  /** Uniform shift of all neutral surface steps; negative darkens the ladder. */
  surfaceShift?: number;
  /** Neutral surface ladder preset. `"oled"` anchors dark chrome at pure #000000. */
  surfaceProfile?: "default" | "oled";
  /** OKLCH lightness for `accent.fill`; defaults to 0.63 dark / 0.55 light. */
  fillLightness?: number;
  /** Gentle syntax temperature nudge (−1 cool … +1 warm, ±12° max). */
  syntaxWarmth?: number;
}

export type Mode = "light" | "dark";

const DEFAULT_SURFACE_HUE = 260;

const surfaceChromaAt = (
  mode: Mode,
  l: number,
  tint: number,
  explicitChroma?: number,
): number => {
  if (explicitChroma !== undefined) {
    return Math.max(0, explicitChroma * tint);
  }
  return Math.max(
    CHROMA.surfaceFloor[mode],
    CHROMA.surface * chromaEnvelope(l, CHROMA.envelopeMean[mode]) * tint,
  );
};

function surface(
  mode: Mode,
  l: number,
  hue: number,
  tint: number,
  explicitChroma?: number,
): string {
  return lchToHex({
    l,
    c: surfaceChromaAt(mode, l, tint, explicitChroma),
    h: hue,
  });
}

function ink(hue: number, l: number, explicitChroma?: number): string {
  const c =
    explicitChroma !== undefined
      ? Math.min(CHROMA.text, explicitChroma * 0.6)
      : CHROMA.text;
  return lchToHex({ l, c, h: hue });
}

/**
 * Nearest lightness that clears `minimum` Lc on `background`, keeping chroma and
 * hue. Solving rather than picking is what makes an arbitrary theme hue legal:
 * a saturated orange and a soft blue reach the same floor at different L.
 */
function chromaticAt(mode: Mode, hue: number, chroma: number, natural: number, background: string, minimum: number): string {
  let best = lchToHex({ l: natural, c: chroma * chromaEnvelope(natural, CHROMA.envelopeMean[mode]), h: hue });
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let step = 0; step <= 100; step += 1) {
    const l = 0.2 + step * 0.0075;
    const colour = lchToHex({ l, c: chroma * chromaEnvelope(l, CHROMA.envelopeMean[mode]), h: hue });
    if (contrast(colour, background) < minimum) continue;
    const distance = Math.abs(l - natural);
    if (distance < bestDistance) {
      best = colour;
      bestDistance = distance;
    }
  }
  return best;
}

function syntaxColour(mode: Mode, hue: number, chroma: number): string {
  const l = mode === "light" ? 0.4 : 0.8;
  return lchToHex({ l, c: chroma * chromaEnvelope(l, CHROMA.envelopeMean[mode]), h: hue });
}

/**
 * Derive the complete override set for a seed. Keys are dotted token paths, so
 * `build.ts` can emit them as `--sat-<kebab>` without a translation table.
 */
export function deriveOverrides(
  seed: Seed,
  mode: Mode,
  /**
   * −1…+1: scales how far each text tier sits from the canvas. 0 is the
   * designed ladder; +1 pushes ~35% further (higher contrast), −1 pulls in.
   * Floors are never crossed — the gates run on the default level, so raising
   * contrast can only help, and lowering it still clears the minimums.
   */
  contrastLevel = 0,
): Record<string, string> {
  const base =
    mode === "dark" && seed.surfaceProfile === "oled"
      ? OLED_DARK_LADDER
      : LADDER[mode];
  const pull = 1 + Math.max(-1, Math.min(1, contrastLevel)) * 0.35;
  const fromCanvas = (l: number) =>
    Math.min(0.995, Math.max(0.02, base.canvas + (l - base.canvas) * pull));
  const ladder: Ladder = {
    ...base,
    tPrimary: fromCanvas(base.tPrimary),
    tSecondary: fromCanvas(base.tSecondary),
    tMuted: fromCanvas(base.tMuted),
    tFaint: fromCanvas(base.tFaint),
  };
  const tint = seed.tint ?? 1;
  const hue = seed.hue;
  const neutralHue = seed.surfaceHue ?? DEFAULT_SURFACE_HUE;
  const sc = seed.surfaceChroma;
  const shift = seed.surfaceShift ?? 0;
  const surfaceL = (l: number) =>
    shift === 0 ? l : Math.min(0.995, Math.max(0.02, l + shift));

  const canvas = surface(mode, surfaceL(ladder.canvas), neutralHue, tint, sc);
  const chrome = surface(mode, surfaceL(ladder.chrome), neutralHue, tint * 1.1, sc);
  const raised = surface(mode, surfaceL(ladder.raised), neutralHue, tint * 1.15, sc);
  const overlay = surface(mode, surfaceL(ladder.overlay), neutralHue, tint * 1.05, sc);
  const border = surface(mode, surfaceL(ladder.border), neutralHue, tint * 1.15, sc);
  const divider = surface(mode, surfaceL(ladder.divider), neutralHue, tint * 1.05, sc);

  const accent = chromaticAt(mode, hue, seed.chroma, mode === "light" ? 0.5 : 0.72, canvas, 75);
  const accentStrong = chromaticAt(mode, hue, seed.chroma, mode === "light" ? 0.44 : 0.8, canvas, 90);
  const codeBg = surface(
    mode,
    surfaceL(mode === "light" ? ladder.canvas - 0.032 : ladder.canvas - 0.024),
    neutralHue,
    tint * 1.1,
    sc,
  );

  const state = (roleHue: number) =>
    chromaticAt(mode, roleHue, CHROMA.state, mode === "light" ? 0.48 : 0.72, canvas, 60);
  const chromatic = (roleHue: number) =>
    chromaticAt(mode, roleHue, CHROMA.state, mode === "light" ? 0.5 : 0.74, canvas, 55);

  const graphEdge = ink(
    neutralHue,
    ladder.canvas + (ladder.tMuted - ladder.canvas) * (mode === "light" ? 0.3 : 0.54),
    sc,
  );
  const graphSeries = Object.fromEntries(
    SERIES.offsets.map((offset, index) => [
      `graph.series.${index + 1}`,
      chromaticAt(
        mode,
        (hue + offset) % 360,
        SERIES.chroma,
        mode === "light" ? 0.5 : 0.74,
        canvas,
        SERIES.minimum,
      ),
    ]),
  ) as Record<string, string>;

  const comment = ink(neutralHue, ladder.tMuted, sc);
  // Keep syntax hues anchored to recognizable developer semantics and only
  // nudge temperature gently (±12°) to harmonize with warm vs cool atmospheres.
  const warmthShift = Math.max(-1, Math.min(1, seed.syntaxWarmth ?? 0)) * 12;
  const syntax: Record<string, string> = {};
  for (const [role, roleHue] of Object.entries(ROLE_HUE.syntax)) {
    if (roleHue < 0) {
      syntax[`syntax.${role}`] = roleHue === -1 ? comment : ink(neutralHue, ladder.tSecondary, sc);
      continue;
    }
    syntax[`syntax.${role}`] = syntaxColour(
      mode,
      (roleHue + warmthShift + 720) % 360,
      CHROMA.syntax[mode],
    );
  }

  const shadowMd =
    mode === "dark"
      ? "0 4px 16px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.06)"
      : "0 1px 2px rgba(0, 0, 0, 0.06), 0 6px 20px rgba(0, 0, 0, 0.08)";
  const shadowLg =
    mode === "dark"
      ? "0 16px 40px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.07)"
      : "0 2px 4px rgba(0, 0, 0, 0.06), 0 16px 40px rgba(0, 0, 0, 0.12)";

  return {
    "surface.0": surface(
      mode,
      surfaceL(mode === "light" ? ladder.chrome - 0.018 : ladder.chrome - 0.022),
      neutralHue,
      tint,
      sc,
    ),
    "surface.1": canvas,
    "surface.2": chrome,
    "surface.3": raised,
    "surface.4": surface(
      mode,
      surfaceL(mode === "light" ? ladder.raised - 0.024 : ladder.raised + 0.032),
      neutralHue,
      tint * 1.15,
      sc,
    ),
    "shadow.md": shadowMd,
    "shadow.lg": shadowLg,
    "text.primary": ink(neutralHue, ladder.tPrimary, sc),
    "text.secondary": ink(neutralHue, ladder.tSecondary, sc),
    "text.muted": ink(neutralHue, ladder.tMuted, sc),
    "text.tertiary": ink(neutralHue, (ladder.tMuted + ladder.tFaint) / 2, sc),
    "text.faint": ink(neutralHue, ladder.tFaint, sc),
    "text.inverse": canvas,
    "text.onAccent": mode === "light" ? "#ffffff" : canvas,
    "accent.primary": accent,
    "accent.fill": lchToHex({
      l: seed.fillLightness ?? (mode === "light" ? 0.55 : 0.63),
      c: seed.chroma,
      h: hue,
    }),
    "accent.strong": accentStrong,
    "accent.blue": chromatic(ROLE_HUE.blue),
    "accent.cyan": chromatic(ROLE_HUE.cyan),
    "accent.green": chromatic(ROLE_HUE.green),
    "accent.orange": chromatic(ROLE_HUE.orange),
    "accent.purple": chromatic(ROLE_HUE.purple),
    "accent.red": chromatic(ROLE_HUE.red),
    "accent.yellow": chromatic(ROLE_HUE.yellow),
    "state.success": state(ROLE_HUE.success),
    "state.warning": state(ROLE_HUE.warning),
    "state.danger": state(ROLE_HUE.danger),
    "state.info": state(ROLE_HUE.info),
    "layout.border": border,
    "layout.divider": divider,
    "layout.sashDivider": surface(
      mode,
      surfaceL(mode === "light" ? ladder.divider - 0.01 : ladder.divider + 0.01),
      neutralHue,
      tint,
      sc,
    ),
    "graph.edge": graphEdge,
    ...graphSeries,
    "editor.codeBg": codeBg,
    "editor.codeMuted": comment,
    "editor.inlineBg": raised,
    "editor.popoverBg": overlay,
    "editor.popoverBorder": border,
    "editor.popoverText": ink(neutralHue, ladder.tPrimary, sc),
    "editor.popoverActiveBg": raised,
    "editor.popoverActiveText": accent,
    ...syntax,
  };
}
