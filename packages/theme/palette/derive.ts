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
import { CHROMA, LADDER, ROLE_HUE, SERIES, type Ladder } from "./ladder";
import { chromaEnvelope, lchToHex } from "./oklch";

export interface Seed {
  /** Theme identity hue in degrees (0–360). */
  hue: number;
  /** Peak accent chroma, 0.06–0.20. */
  chroma: number;
  /** Surface tint multiplier; 1 = default, 1.4 = chrome clearly hued. */
  tint?: number;
}

export type Mode = "light" | "dark";

const floorOrEnvelope = (mode: Mode, l: number, tint: number): number =>
  Math.max(
    CHROMA.surfaceFloor[mode],
    CHROMA.surface * chromaEnvelope(l, CHROMA.envelopeMean[mode]) * tint,
  );

function surface(mode: Mode, l: number, hue: number, tint: number): string {
  return lchToHex({ l, c: floorOrEnvelope(mode, l, tint), h: hue });
}

function ink(hue: number, l: number): string {
  return lchToHex({ l, c: CHROMA.text, h: hue });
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
  const base = LADDER[mode];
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

  const canvas = surface(mode, ladder.canvas, hue, tint);
  const chrome = surface(mode, ladder.chrome, hue, tint * 1.5);
  const raised = surface(mode, ladder.raised, hue, tint * 2.2);
  const overlay = surface(mode, ladder.overlay, hue, tint * 1.2);
  const border = surface(mode, ladder.border, hue, tint * 3.6);
  const divider = surface(mode, ladder.divider, hue, tint * 3);

  const accent = chromaticAt(mode, hue, seed.chroma, mode === "light" ? 0.5 : 0.72, canvas, 75);
  const accentStrong = chromaticAt(mode, hue, seed.chroma, mode === "light" ? 0.44 : 0.8, canvas, 90);
  const codeBg = surface(mode, mode === "light" ? ladder.canvas - 0.05 : ladder.canvas + 0.03, hue, tint * 2.6);

  const state = (roleHue: number) =>
    chromaticAt(mode, roleHue, CHROMA.state, mode === "light" ? 0.48 : 0.72, canvas, 60);
  const chromatic = (roleHue: number) =>
    chromaticAt(mode, roleHue, CHROMA.state, mode === "light" ? 0.5 : 0.74, canvas, 55);

  // Graph ink: a ladder step from the canvas toward muted text, which keeps the
  // theme hue and the text ramp's predictable contrast. APCA is asymmetric by
  // polarity, so the dark canvas needs the larger step to land on the same
  // visible weight as the light one. The series is categorical identity for the
  // optional tag/folder/cluster modes — never a status colour.
  const graphEdge = ink(
    hue,
    ladder.canvas + (ladder.tMuted - ladder.canvas) * (mode === "light" ? 0.3 : 0.5),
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

  const comment = ink(hue, ladder.tMuted);
  // Syntax hues keep their relative distances but rotate with the theme, so a
  // warm theme reads warm and a cool theme reads cool. Without the rotation every
  // theme shares one syntax palette and the catalogue collapses into copies.
  const rotation = seed.chroma >= 0.05 ? hue - ROLE_HUE.referenceHue : 0;
  const syntax: Record<string, string> = {};
  for (const [role, roleHue] of Object.entries(ROLE_HUE.syntax)) {
    if (roleHue < 0) {
      // Neutral roles follow text, so code punctuation never competes with code.
      syntax[`syntax.${role}`] = roleHue === -1 ? comment : ink(hue, ladder.tSecondary);
      continue;
    }
    syntax[`syntax.${role}`] = syntaxColour(
      mode,
      (roleHue + rotation + 720) % 360,
      CHROMA.syntax[mode],
    );
  }

  return {
    "surface.0": surface(mode, ladder.canvas - (mode === "light" ? 0.018 : -0.012), hue, tint),
    "surface.1": canvas,
    "surface.2": chrome,
    "surface.3": raised,
    "surface.4": surface(mode, ladder.raised + 0.022, hue, tint * 2.4),
    "text.primary": ink(hue, ladder.tPrimary),
    "text.secondary": ink(hue, ladder.tSecondary),
    "text.muted": ink(hue, ladder.tMuted),
    "text.tertiary": ink(hue, (ladder.tMuted + ladder.tFaint) / 2),
    "text.faint": ink(hue, ladder.tFaint),
    "text.inverse": canvas,
    "text.onAccent": mode === "light" ? "#ffffff" : canvas,
    "accent.primary": accent,
    "accent.fill": lchToHex({
      l: mode === "light" ? 0.55 : 0.63,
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
    // Subtle Obsidian-style hairline: sits just past `border` with restrained
    // surface tint so chrome seams read cleanly without overpowering content.
    "layout.sashDivider": surface(
      mode,
      mode === "light" ? ladder.border - 0.01 : ladder.border + 0.015,
      hue,
      tint * 1.6,
    ),
    "graph.edge": graphEdge,
    ...graphSeries,
    "editor.codeBg": codeBg,
    "editor.codeMuted": comment,
    "editor.inlineBg": raised,
    "editor.popoverBg": overlay,
    "editor.popoverBorder": border,
    "editor.popoverText": ink(hue, ladder.tPrimary),
    "editor.popoverMuted": ink(hue, ladder.tMuted),
    "editor.popoverActiveBg": raised,
    "editor.popoverActiveText": accent,
    ...syntax,
  };
}
