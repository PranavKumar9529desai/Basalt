// Node/edge color derivation from the `--sat-*` theme tokens (ADR-031 §3
// graph split, ADR-098 graph encoding). `readThemeColors` resolves CSS custom
// properties once per theme change; `colorFor` maps a full-graph node to its
// drawn RGB triple and `nodeTypeOf` maps it to its glyph.
//
// A node's colour carries ink level, never type: notes/folders/attachments/
// unresolved links share the gated `graph.node` role and are told apart by
// shape in the shader. Tags keep the app's tag accent, so the graph and prose
// agree on what a tag looks like.
import type { GraphColorMode } from "../types";
import type { GraphColorGroup } from "../types";
import { evaluateColorGroups } from "./colorGroups";
import { segmentsOf } from "@workspace/ui";

type Rgb = [number, number, number];

/** Glyph enum uploaded to the renderer's `aType` attribute. */
export const NODE_TYPE = {
  note: 0,
  folder: 1,
  tag: 2,
  attachment: 3,
  unresolved: 4,
} as const;

export interface ThemeColors {
  note: Rgb;
  tag: Rgb;
  focused: Rgb;
  series: Rgb[];
  edge: Rgb;
  label: string;
  /** Canvas background as CSS. */
  background: string;
  /** True when that background is light; the graph spends less ink there. */
  light: boolean;
  hoverFill: Rgb;
  hoverRing: Rgb;
}

export const FALLBACK_COLORS: ThemeColors = {
  note: [0.54, 0.56, 0.62],
  tag: [1, 0.42, 0],
  focused: [1, 0.42, 0],
  series: [
    [0.22, 0.74, 0.97],
    [0.13, 0.83, 0.93],
    [0.13, 0.77, 0.37],
    [0.96, 0.62, 0.04],
    [0.65, 0.55, 0.98],
    [0.96, 0.25, 0.37],
  ],
  edge: [0.45, 0.49, 0.58],
  label: "#f2f4f8",
  background: "#101514",
  light: false,
  hoverFill: [1, 0.42, 0],
  hoverRing: [0.06, 0.08, 0.08],
};

/** sRGB relative luminance (WCAG), from a 0..1 triple. */
function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function readThemeColors(): ThemeColors {
  if (typeof document === "undefined") return FALLBACK_COLORS;
  const probe = document.createElement("div");
  probe.style.display = "none";
  (document.body ?? document.documentElement).appendChild(probe);

  /** `rgb()`/`rgba()` → 0..1 triple; `null` for anything the browser did not resolve. */
  const parseRgb = (value: string): Rgb | null => {
    const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(value);
    if (!m) return null;
    const rgb: Rgb = [
      Number(m[1]) / 255,
      Number(m[2]) / 255,
      Number(m[3]) / 255,
    ];
    // An unresolved token computes to transparent/near-black; use the fallback.
    return rgb[0] + rgb[1] + rgb[2] < 0.12 ? null : rgb;
  };
  const resolve = (name: string, fallback: string): Rgb => {
    probe.style.color = `var(${name}, ${fallback})`;
    const resolved = parseRgb(getComputedStyle(probe).color);
    if (resolved) return resolved;
    probe.style.color = fallback;
    return parseRgb(getComputedStyle(probe).color) ?? [0.55, 0.58, 0.65];
  };
  const resolveCss = (name: string, fallback: string): string => {
    probe.style.color = fallback;
    probe.style.color = `var(${name}, ${fallback})`;
    return getComputedStyle(probe).color || fallback;
  };
  const background = resolveCss("--sat-graph-background", "#101514");
  const backgroundRgb = resolve("--sat-graph-background", "#101514");
  const colors: ThemeColors = {
    note: resolve("--sat-graph-node", "#8a8f9e"),
    tag: resolve("--sat-graph-tag", "#ff6a00"),
    focused: resolve("--sat-graph-node-focused", "#ff6a00"),
    series: [
      resolve("--sat-graph-series-1", "#38bdf8"),
      resolve("--sat-graph-series-2", "#22d3ee"),
      resolve("--sat-graph-series-3", "#22c55e"),
      resolve("--sat-graph-series-4", "#f59e0b"),
      resolve("--sat-graph-series-5", "#a78bfa"),
      resolve("--sat-graph-series-6", "#f43f5e"),
    ],
    edge: resolve("--sat-graph-edge", "#737c94"),
    label: resolveCss("--sat-graph-label", "#f2f4f8"),
    background,
    light: luminance(backgroundRgb) > 0.5,
    hoverFill: resolve("--sat-graph-hover-fill", "#ff6a00"),
    hoverRing: resolve("--sat-graph-hover-ring", "#101514"),
  };
  probe.parentNode?.removeChild(probe);
  return colors;
}

export interface ColorContext {
  colors: ThemeColors;
  mode: GraphColorMode;
  isTag: boolean[];
  isFolder: boolean[];
  isUnresolved?: boolean[];
  focusedPath?: string | null;
  paths: string[];
  attach: boolean[];
  cluster: Uint32Array;
  clusterCount: number;
  tags: string[][];
  colorGroups?: GraphColorGroup[];
}

/** Stable bucket hash for categorical modes. */
function hashString(value: string): number {
  let hash = 0;
  for (const char of value) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash;
}

/**
 * Glyph for a node. Priority matches `colorFor`: a tag is a tag before it is a
 * folder or an attachment, so colour and shape can never disagree.
 */
export function nodeTypeOf(full: number, ctx: ColorContext): number {
  if (ctx.isTag[full]) return NODE_TYPE.tag;
  if (ctx.isUnresolved?.[full]) return NODE_TYPE.unresolved;
  if (ctx.attach[full]) return NODE_TYPE.attachment;
  if (ctx.isFolder[full]) return NODE_TYPE.folder;
  return NODE_TYPE.note;
}

/** Glyph types for every node in a (subset) index map — one per drawn node. */
export function buildNodeTypes(
  map: number[],
  ctx: ColorContext,
): Float32Array {
  const types = new Float32Array(map.length);
  for (let i = 0; i < map.length; i++) types[i] = nodeTypeOf(map[i], ctx);
  return types;
}

/** Drawn RGB triple for a full-graph node under the current color mode. */
function colorFor(full: number, ctx: ColorContext): Rgb {
  const tc = ctx.colors;
  if (ctx.focusedPath && ctx.paths[full] === ctx.focusedPath) {
    return tc.focused;
  }
  // Priority: user-defined color groups evaluated in definition order.
  if (ctx.colorGroups?.length) {
    const match = evaluateColorGroups(
      full,
      ctx.colorGroups,
      { tags: ctx.tags, paths: ctx.paths, isTag: ctx.isTag },
    );
    if (match) return match;
  }
  // Type accents apply regardless of the color mode: a tag is the app's tag
  // accent, everything else shares the node ink and is separated by its glyph.
  if (ctx.isTag[full]) return tc.tag;
  const mode = ctx.mode;
  if (mode === "single") return tc.note;
  const series = tc.series;
  if (mode === "cluster" && ctx.clusterCount > 1) {
    return series[(ctx.cluster[full] ?? 0) % series.length];
  }
  if (mode === "folder" && ctx.isFolder[full]) {
    return series[hashString(ctx.paths[full] ?? "") % series.length];
  }
  if (mode === "tag") {
    const ts = ctx.tags[full];
    if (ts && ts.length) {
      return series[hashString(ts[0]) % series.length];
    }
  }
  if (mode === "folder") {
    const seg = segmentsOf(ctx.paths[full] ?? "");
    const folder = seg.length > 1 ? seg[0] : "";
    if (folder) {
      return series[hashString(folder) % series.length];
    }
  }
  return tc.note;
}

/** Drawn RGB triples for every node in a (subset) index map — the shared
 * color-array build used by recolor, rebuild, and renderer resource
 * recreation. */
export function buildColorArray(
  map: number[],
  colorContext: ColorContext,
): Float32Array {
  const cols = new Float32Array(map.length * 3);
  for (let i = 0; i < map.length; i++) {
    const c = colorFor(map[i], colorContext);
    cols[i * 3] = c[0];
    cols[i * 3 + 1] = c[1];
    cols[i * 3 + 2] = c[2];
  }
  return cols;
}
