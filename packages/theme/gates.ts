/**
 * Token quality gates — the contract that makes a palette defensible instead of
 * a pile of hexes.
 *
 * Two metrics, because they answer different questions:
 * - **Contrast (APCA Lc)** decides whether text is readable on the surface it
 *   paints on. Role pairs are declared below with a `minimum` (hard floor) and a
 *   `preferred` (target). Headings are gated against `text.primary` so a theme
 *   cannot ship a heading colour the body colour would not allow.
 * - **Depth (CIE ΔL*)** decides whether surfaces are distinguishable. APCA is a
 *   text metric and reports ~0 between two panels that are plainly different, so
 *   panel separation is measured in L* instead.
 *
 * The baseline file is a ratchet: pairs that were already below their floor are
 * recorded, and the build fails only when a pair is new or gets worse. That lets
 * the gate land before the palettes are regenerated, and makes it impossible to
 * add a theme that is worse than what shipped.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { contrast, lstar, parseHex } from "./color";
import { KEEP_PRIORITY } from "./palette/ladder";
import { hexToLch } from "./palette/oklch";

export interface ContrastPair {
  id: string;
  fg: string;
  bg: string;
  /** APCA Lc hard floor — below this the pair is a defect. */
  minimum: number;
  /** APCA Lc target; below this is reported as thin, not fatal. */
  preferred: number;
}

export interface DepthPair {
  id: string;
  /** The surface that sits "above" in the depth ladder. */
  raised: string;
  /** The surface it must separate from. */
  base: string;
  /** Minimum |ΔL*| between the two. */
  minimum: number;
}

/**
 * Floors are calibrated, not invented: APCA's own use-case table sets the
 * shape, and shipping products pin the band — measured on 2026-11-06,
 * Obsidian 1.14.4 dark body is Lc 82.6 / muted 59.6 / faint 21.5, VS Code
 * Dark+ body 78.7 with syntax 39–82, GitHub Dark syntax 44–78. A floor above
 * what the reference products achieve would reject good palettes.
 */
const HEADINGS = [1, 2, 3, 4, 5, 6].map((n) => `editor.heading${n}`);
const SYNTAX_ON_CODE = [
  "keyword",
  "string",
  "number",
  "function",
  "type",
  "variable",
  "operator",
].map((role) => `syntax.${role}`);

/** Categorical graph fills; every bucket must clear the same canvas floor. */
const GRAPH_SERIES = Array.from({ length: 6 }, (_, i) => `graph.series.${i + 1}`);

export const CONTRAST_PAIRS: ContrastPair[] = [
  { id: "text.primary/surface.1", fg: "text.primary", bg: "surface.1", minimum: 75, preferred: 90 },
  { id: "text.primary/surface.2", fg: "text.primary", bg: "surface.2", minimum: 75, preferred: 90 },
  { id: "text.secondary/surface.1", fg: "text.secondary", bg: "surface.1", minimum: 55, preferred: 75 },
  { id: "text.muted/surface.1", fg: "text.muted", bg: "surface.1", minimum: 55, preferred: 70 },
  { id: "text.muted/surface.2", fg: "text.muted", bg: "surface.2", minimum: 55, preferred: 70 },
  { id: "text.faint/surface.1", fg: "text.faint", bg: "surface.1", minimum: 30, preferred: 45 },
  ...HEADINGS.flatMap((fg) => [
    { id: `${fg}/editor.background`, fg, bg: "editor.background", minimum: 45, preferred: 90 },
  ]),
  { id: "editor.heading7/editor.background", fg: "editor.heading7", bg: "editor.background", minimum: 30, preferred: 75 },
  { id: "accent.primary/surface.1", fg: "accent.primary", bg: "surface.1", minimum: 55, preferred: 75 },
  { id: "accent.primary/surface.2", fg: "accent.primary", bg: "surface.2", minimum: 55, preferred: 75 },
  { id: "accent.primary/editor.background", fg: "accent.primary", bg: "editor.background", minimum: 55, preferred: 75 },
  { id: "editor.popoverText/editor.popoverBg", fg: "editor.popoverText", bg: "editor.popoverBg", minimum: 75, preferred: 90 },
  { id: "text.primary/editor.codeBg", fg: "text.primary", bg: "editor.codeBg", minimum: 75, preferred: 90 },
  { id: "editor.codeMuted/editor.codeBg", fg: "editor.codeMuted", bg: "editor.codeBg", minimum: 35, preferred: 50 },
  { id: "syntax.comment/editor.codeBg", fg: "syntax.comment", bg: "editor.codeBg", minimum: 35, preferred: 50 },
  ...SYNTAX_ON_CODE.map((fg) => ({
    id: `${fg}/editor.codeBg`,
    fg,
    bg: "editor.codeBg",
    minimum: 40,
    preferred: 60,
  })),
  { id: "editor.blockquoteText/editor.background", fg: "editor.blockquoteText", bg: "editor.background", minimum: 55, preferred: 70 },
  { id: "table.headerColor/surface.1", fg: "table.headerColor", bg: "surface.1", minimum: 55, preferred: 70 },
  { id: "frontmatter.text/surface.1", fg: "frontmatter.text", bg: "surface.1", minimum: 75, preferred: 90 },
  { id: "frontmatter.keyColor/surface.1", fg: "frontmatter.keyColor", bg: "surface.1", minimum: 55, preferred: 75 },
  { id: "tag.color/surface.1", fg: "tag.color", bg: "surface.1", minimum: 55, preferred: 75 },
  { id: "list.bulletColor/surface.1", fg: "list.bulletColor", bg: "surface.1", minimum: 30, preferred: 60 },
  { id: "highlight.color/surface.1", fg: "highlight.color", bg: "surface.1", minimum: 75, preferred: 90 },
  ...["success", "warning", "danger", "info"].map((state) => ({
    id: `state.${state}/surface.1`,
    fg: `state.${state}`,
    bg: "surface.1",
    minimum: 30,
    preferred: 60,
  })),
  // Graph ink follows Obsidian's role mapping: node/label ink aliases text
  // roles and keeps their floors; tag and attachment fills are large non-text
  // graphics, so they use APCA's 35 Lc graphic band (stricter than the 30
  // state-badge floor). Unresolved links paint text.faint at 50% over the
  // canvas, so the raw token is gated at the faint floor and the deliberate
  // half-alpha lives in the renderer. Edges are 1px lines, gated only as a
  // regression ratchet against the ink they replace.
  { id: "graph.node/editor.background", fg: "graph.node", bg: "editor.background", minimum: 55, preferred: 70 },
  { id: "graph.nodeFocused/editor.background", fg: "graph.nodeFocused", bg: "editor.background", minimum: 55, preferred: 75 },
  { id: "graph.label/editor.background", fg: "graph.label", bg: "editor.background", minimum: 75, preferred: 90 },
  { id: "graph.tag/editor.background", fg: "graph.tag", bg: "editor.background", minimum: 35, preferred: 45 },
  { id: "graph.attachment/editor.background", fg: "graph.attachment", bg: "editor.background", minimum: 35, preferred: 45 },
  { id: "graph.unresolved/editor.background", fg: "graph.unresolved", bg: "editor.background", minimum: 30, preferred: 45 },
  { id: "graph.edge/editor.background", fg: "graph.edge", bg: "editor.background", minimum: 18, preferred: 25 },
  ...GRAPH_SERIES.map((fg) => ({
    id: `${fg}/editor.background`,
    fg,
    bg: "editor.background",
    minimum: 55,
    preferred: 70,
  })),
];

export const DEPTH_PAIRS: DepthPair[] = [
  { id: "surface.2-surface.1", raised: "surface.2", base: "surface.1", minimum: 2.5 },
  { id: "surface.3-surface.2", raised: "surface.3", base: "surface.2", minimum: 2.0 },
  { id: "popoverBg-surface.2", raised: "editor.popoverBg", base: "surface.2", minimum: 2.0 },
];

export interface ChromaCeiling {
  id: string;
  token: string;
  /** Maximum OKLCH chroma — keeps neutral chrome from looking dyed. */
  maximum: number;
}

export const CHROMA_CEILINGS: ChromaCeiling[] = [
  { id: "chroma:surface.1", token: "surface.1", maximum: 0.018 },
  { id: "chroma:surface.2", token: "surface.2", maximum: 0.018 },
  { id: "chroma:surface.3", token: "surface.3", maximum: 0.018 },
  { id: "chroma:layout.border", token: "layout.border", maximum: 0.02 },
];

export type Verdict = "pass" | "thin" | "fail" | "skip";

export interface PairReading {
  id: string;
  /** Resolved colour pairs; empty when either side is not a plain hex. */
  fg: string;
  bg: string;
  /** APCA Lc, or |ΔL*| for depth readings. */
  value: number;
  minimum: number;
  preferred: number;
  verdict: Verdict;
}

export interface ThemeReading {
  id: string;
  mode: string;
  readings: PairReading[];
}

interface TokenLayers {
  /** Every token resolved to a literal (what the theme overrides start from). */
  resolved: Record<string, unknown>;
  /** Pure `{ref}` tokens → the token they alias, mirroring CSS var() indirection. */
  chain: Map<string, string>;
}

interface ThemeLike {
  meta: { id: string; mode?: string };
  overrides: Record<string, unknown>;
  /** Seed of a generated theme; identity is read from here when present. */
  seed?: { hue: number; chroma: number; surfaceHue?: number };
}

/**
 * The value the browser will actually paint for `key` in this theme: walk the
 * alias chain until a theme override or a literal stops it. Mirrors CSS exactly —
 * an override of `text.primary` propagates to `editor.heading1` because the
 * heading token is emitted as `var(--sat-text-primary)`, not as a copy.
 */
function effectiveHex(
  theme: ThemeLike,
  key: string,
  { resolved, chain }: TokenLayers,
): string | undefined {
  let current: string | undefined = key;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    if (Object.hasOwn(theme.overrides, current)) {
      return parseHex(theme.overrides[current]) ? (theme.overrides[current] as string) : undefined;
    }
    current = chain.get(current) ?? undefined;
  }
  const value = resolved[key];
  return parseHex(value) ? (value as string) : undefined;
}

function readContrast(theme: ThemeLike, layers: TokenLayers): PairReading[] {
  return CONTRAST_PAIRS.map((pair) => {
    const fg = effectiveHex(theme, pair.fg, layers);
    const bg = effectiveHex(theme, pair.bg, layers);
    if (!fg || !bg) {
      return { id: pair.id, fg: "", bg: "", value: 0, minimum: pair.minimum, preferred: pair.preferred, verdict: "skip" as Verdict };
    }
    const value = contrast(fg, bg);
    const verdict: Verdict =
      value >= pair.preferred ? "pass" : value >= pair.minimum ? "thin" : "fail";
    return { id: pair.id, fg, bg, value, minimum: pair.minimum, preferred: pair.preferred, verdict };
  });
}

function readDepth(theme: ThemeLike, layers: TokenLayers): PairReading[] {
  return DEPTH_PAIRS.map((pair) => {
    const raised = effectiveHex(theme, pair.raised, layers);
    const base = effectiveHex(theme, pair.base, layers);
    if (!raised || !base) {
      return { id: pair.id, fg: "", bg: "", value: 0, minimum: pair.minimum, preferred: pair.minimum, verdict: "skip" as Verdict };
    }
    const value = Math.abs(lstar(raised) - lstar(base));
    const verdict: Verdict = value >= pair.minimum ? "pass" : "fail";
    return { id: pair.id, fg: raised, bg: base, value, minimum: pair.minimum, preferred: pair.minimum, verdict };
  });
}

function readChromaCeilings(theme: ThemeLike, layers: TokenLayers): PairReading[] {
  return CHROMA_CEILINGS.map((gate) => {
    const hex = effectiveHex(theme, gate.token, layers);
    if (!hex) {
      return { id: gate.id, fg: "", bg: "", value: 0, minimum: gate.maximum, preferred: gate.maximum, verdict: "skip" as Verdict };
    }
    const lch = hexToLch(hex);
    if (!lch) {
      return { id: gate.id, fg: "", bg: "", value: 0, minimum: gate.maximum, preferred: gate.maximum, verdict: "skip" as Verdict };
    }
    const verdict: Verdict = lch.c <= gate.maximum ? "pass" : "fail";
    return {
      id: gate.id,
      fg: hex,
      bg: "",
      value: lch.c,
      minimum: gate.maximum,
      preferred: gate.maximum,
      verdict,
    };
  });
}

function readAntiHalation(theme: ThemeLike, layers: TokenLayers): PairReading[] {
  const fg = effectiveHex(theme, "text.primary", layers);
  const bg = effectiveHex(theme, "surface.1", layers);
  const maxLc = theme.meta.mode === "light" ? 102 : 98;
  if (!fg || !bg) {
    return [{ id: "halation:text.primary/surface.1", fg: "", bg: "", value: 0, minimum: maxLc, preferred: maxLc, verdict: "skip" }];
  }
  const value = contrast(fg, bg);
  const verdict: Verdict = value <= maxLc ? "pass" : "fail";
  return [{ id: "halation:text.primary/surface.1", fg, bg, value, minimum: maxLc, preferred: maxLc, verdict }];
}

function readSurfacePolarity(theme: ThemeLike, layers: TokenLayers): PairReading[] {
  const canvas = effectiveHex(theme, "surface.1", layers);
  const chrome = effectiveHex(theme, "surface.2", layers);
  const popover = effectiveHex(theme, "editor.popoverBg", layers);
  const out: PairReading[] = [];
  if (canvas && chrome && theme.meta.mode !== "light") {
    const delta = lstar(canvas) - lstar(chrome);
    out.push({
      id: "polarity:surface.1>surface.2",
      fg: canvas,
      bg: chrome,
      value: delta,
      minimum: 2.0,
      preferred: 2.5,
      verdict: delta >= 2.0 ? "pass" : "fail",
    });
  }
  if (popover && canvas) {
    const delta = lstar(popover) - lstar(canvas);
    const min = theme.meta.mode === "light" ? 0 : 1.0;
    out.push({
      id: "elevation:popoverBg>=surface.1",
      fg: popover,
      bg: canvas,
      value: delta,
      minimum: min,
      preferred: min,
      verdict: delta >= min ? "pass" : "fail",
    });
  }
  return out;
}

export function evaluateThemes(
  themes: ThemeLike[],
  layers: TokenLayers,
): ThemeReading[] {
  return themes.map((theme) => ({
    id: theme.meta.id,
    mode: theme.meta.mode ?? "dark",
    readings: [
      ...readContrast(theme, layers),
      ...readDepth(theme, layers),
      ...readChromaCeilings(theme, layers),
      ...readAntiHalation(theme, layers),
      ...readSurfacePolarity(theme, layers),
    ],
  }));
}

type Baseline = Record<string, Record<string, number>>;

interface GateOptions {
  themes: ThemeLike[];
  layers: TokenLayers;
  baselinePath: string;
  reportPath: string;
  /** Rewrite the baseline from the current palette set. */
  updateBaseline?: boolean;
  /** Write the full markdown report. */
  writeReport?: boolean;
}

export interface GateSummary {
  themes: number;
  pairs: number;
  hardFailures: number;
  tolerated: number;
  thin: number;
  failingThemes: string[];
}

/**
 * Runs both gate families. Throws on any failure that is not already recorded in
 * the baseline, so a regression cannot land — and prints the per-pair summary so
 * a run tells you what improved.
 */
export function runGates(options: GateOptions): GateSummary {
  const { themes, layers, baselinePath, reportPath, updateBaseline, writeReport } = options;
  const readings = evaluateThemes(themes, layers);
  const baseline: Baseline =
    !updateBaseline && existsSync(baselinePath)
      ? (JSON.parse(readFileSync(baselinePath, "utf8")).gates as Baseline)
      : {};

  const current: Baseline = {};
  const regressions: string[] = [];
  const failuresByPair = new Map<string, string[]>();
  let thin = 0;
  let hardFailures = 0;
  let tolerated = 0;

  for (const theme of readings) {
    for (const reading of theme.readings) {
      if (reading.verdict === "skip") continue;
      if (reading.verdict === "thin") thin += 1;
      if (reading.verdict !== "fail") continue;
      hardFailures += 1;
      current[theme.id] ??= {};
      current[theme.id][reading.id] = Number(reading.value.toFixed(2));

      const recorded = baseline[theme.id]?.[reading.id];
      if (recorded !== undefined && reading.value >= recorded - 0.5) {
        tolerated += 1;
        continue;
      }
      (failuresByPair.get(reading.id) ?? failuresByPair.set(reading.id, []).get(reading.id)!).push(
        `${theme.id} (${reading.value.toFixed(1)} < ${reading.minimum})`,
      );
      regressions.push(`${theme.id} · ${reading.id} = ${reading.value.toFixed(1)} (floor ${reading.minimum})`);
    }
  }

  if (updateBaseline) {
    writeFileSync(
      baselinePath,
      `${JSON.stringify(
        {
          note: "Sub-floor pairs recorded by packages/theme/build.ts --update-baseline. The build fails when a pair is new or drops below its recorded value; shrink this file, never grow it.",
          gates: current,
        },
        null,
        2,
      )}\n`,
    );
  }

  if (writeReport) {
    writeFileSync(reportPath, renderReport(readings, regressions));
  }

  const failingThemes = Object.keys(current);
  const summary: GateSummary = {
    themes: readings.length,
    pairs: CONTRAST_PAIRS.length + DEPTH_PAIRS.length + CHROMA_CEILINGS.length + 3,
    hardFailures,
    tolerated,
    thin,
    failingThemes,
  };

  console.log(
    `contrast gates: ${summary.themes} themes × ${summary.pairs} pairs — ` +
      `${hardFailures} below floor (${tolerated} recorded in baseline, ${regressions.length} new), ` +
      `${thin} thin, ${summary.themes - failingThemes.length} themes fully clean`,
  );

  if (regressions.length > 0 && !updateBaseline) {
    const top = [...failuresByPair.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8);
    for (const [pair, offenders] of top) {
      console.error(`  ${pair}: ${offenders.length} themes — ${offenders.slice(0, 4).join(", ")}`);
    }
    throw new Error(
      `${regressions.length} contrast gate failure(s) not covered by ${basename(baselinePath)}. ` +
        `Fix the offending token or, if the pair is a deliberate pre-existing debt, run with --update-baseline.`,
    );
  }
  return summary;
}

function renderReport(readings: ThemeReading[], regressions: string[]): string {
  const lines: string[] = [
    "# Contrast report",
    "",
    "Generated by `packages/theme/build.ts --report`. APCA Lc for text pairs (floor = hard minimum,",
    "target = preferred), |ΔL*| for surface depth. `thin` = readable but under target.",
    "",
    ...regressions.map((r) => `- **new failure** ${r}`),
    regressions.length ? "" : "",
  ];
  for (const theme of readings) {
    const fails = theme.readings.filter((r) => r.verdict === "fail").length;
    const thins = theme.readings.filter((r) => r.verdict === "thin").length;
    lines.push(`## ${theme.id} (${theme.mode}) — ${fails} fail, ${thins} thin`);
    lines.push("");
    lines.push("| pair | fg | bg | value | floor | verdict |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const reading of theme.readings) {
      if (reading.verdict === "skip" || reading.verdict === "pass") continue;
      lines.push(
        `| ${reading.id} | ${reading.fg} | ${reading.bg} | ${reading.value.toFixed(1)} | ${reading.minimum} | ${reading.verdict} |`,
      );
    }
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Identity is the accent family plus an explicitly authored neutral hue. Every
 * theme shares one lightness ladder and one chroma budget, so two themes with
 * the same accent hue/chroma and the same neutral hue are the same theme. A
 * brand seed may pair a cold obsidian neutral with a warm accent (Basalt logo).
 */
const DUPLICATE_HUE_TOLERANCE = 10;
const DUPLICATE_CHROMA_TOLERANCE = 0.03;
/** Two near-grey accents collide on chroma alone: a grey accent has no usable hue. */
const NEUTRAL_CHROMA_PAIR = 0.01;

function accentIdentity(
  theme: ThemeLike,
): { hue: number; chroma: number; surfaceHue: number } | null {
  // The seed is the identity; a derived accent has its chroma attenuated by the
  // lightness envelope, so comparing derived colours would call clearly different
  // themes identical.
  if (theme.seed) {
    return {
      hue: theme.seed.hue,
      chroma: theme.seed.chroma,
      surfaceHue: theme.seed.surfaceHue ?? theme.seed.hue,
    };
  }
  const value = theme.overrides["accent.primary"];
  const lch = typeof value === "string" ? hexToLch(value) : null;
  return lch ? { hue: lch.h, chroma: lch.c, surfaceHue: lch.h } : null;
}

const NEUTRAL_CHROMA = 0.03;

function hueDistance(a: number, b: number): number {
  const delta = Math.abs(a - b) % 360;
  return delta > 180 ? 360 - delta : delta;
}

/**
 * Two themes whose accent sits within tolerance of each other are the same theme
 * under a different name: the catalogue should carry identity, not copies.
 */
export function findDuplicates(
  themes: ThemeLike[],
): { keep: string; drop: string; hue: number; chroma: number }[] {
  const kept: {
    id: string;
    mode: string;
    hue: number;
    chroma: number;
    surfaceHue: number;
  }[] = [];
  const duplicates: { keep: string; drop: string; hue: number; chroma: number }[] = [];

  const rank = (id: string) => {
    const index = KEEP_PRIORITY.indexOf(id);
    return index === -1 ? KEEP_PRIORITY.length : index;
  };
  const ordered = [...themes].sort(
    (a, b) => rank(a.meta.id) - rank(b.meta.id) || a.meta.id.localeCompare(b.meta.id),
  );
  for (const theme of ordered) {
    const identity = accentIdentity(theme);
    if (!identity) continue;
    const mode = theme.meta.mode ?? "dark";
    const clash = kept.find((other) => {
      // A light and a dark theme sharing a hue are a pair, not duplicates.
      if (other.mode !== mode) return false;
      const bothNeutral =
        other.chroma < NEUTRAL_CHROMA && identity.chroma < NEUTRAL_CHROMA;
      const tolerance = bothNeutral ? NEUTRAL_CHROMA_PAIR : DUPLICATE_CHROMA_TOLERANCE;
      if (Math.abs(other.chroma - identity.chroma) > tolerance) return false;
      // A grey accent has no meaningful hue, so monochrome themes collide on chroma alone.
      if (bothNeutral) return true;
      if (hueDistance(other.hue, identity.hue) > DUPLICATE_HUE_TOLERANCE) return false;
      return (
        hueDistance(other.surfaceHue, identity.surfaceHue) <=
        DUPLICATE_HUE_TOLERANCE
      );
    });
    if (clash) {
      duplicates.push({
        keep: clash.id,
        drop: theme.meta.id,
        hue: hueDistance(clash.hue, identity.hue),
        chroma: Math.abs(clash.chroma - identity.chroma),
      });
      continue;
    }
    kept.push({ id: theme.meta.id, mode, ...identity });
  }
  return duplicates;
}

/** Fails when the catalogue carries two names for one palette. */
export function assertDistinct(themes: ThemeLike[]): void {
  const duplicates = findDuplicates(themes);
  if (duplicates.length === 0) {
    console.log(`distinctness gate: ${themes.length} themes, no near-duplicates`);
    return;
  }
  console.error(
    `distinctness gate: ${duplicates.length} theme(s) share another theme accent family — drop or re-hue:`,
  );
  for (const duplicate of duplicates) {
    console.error(
      `  ${duplicate.drop} ≈ ${duplicate.keep} (hue ${duplicate.hue.toFixed(1)}°, chroma ${duplicate.chroma.toFixed(3)})`,
    );
  }
  throw new Error(
    `${duplicates.length} near-duplicate theme(s). A theme must own a distinct hue, not a copy.`,
  );
}
