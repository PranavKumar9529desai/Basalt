// Node/edge color derivation from the `--sat-*` theme tokens (ADR-031 §3
// graph split). `readThemeColors` resolves CSS custom properties once per
// theme change; `colorFor` maps a full-graph node to its drawn RGB triple.
import type { GraphColorMode } from "../types";
import type { GraphColorGroup } from "../types";
import { evaluateColorGroups } from "./colorGroups";
import { segmentsOf } from "@workspace/ui";

export interface ThemeColors {
  note: [number, number, number];
  attachment: [number, number, number];
  unresolved: [number, number, number];
  focused: [number, number, number];
  tag: [number, number, number][];
  tagFill: [number, number, number];
  edge: [number, number, number];
  label: string;
  /** Canvas background as CSS. */
  background: string;
  /** Canvas background as RGB, for the unresolved 50% composite. */
  backgroundRgb: [number, number, number];
  /** True when that background is light; the graph spends less ink there. */
  light: boolean;
  hoverFill: [number, number, number];
  hoverRing: [number, number, number];
}
export const FALLBACK_COLORS: ThemeColors = {
  note: [0.54, 0.56, 0.62],
  attachment: [0.96, 0.62, 0.04],
  unresolved: [0.39, 0.41, 0.46],
  focused: [0.54, 0.56, 0.62],
  tag: [
    [0.3, 0.76, 1],
    [0.25, 0.73, 0.31],
    [0.82, 0.6, 0.13],
    [0.97, 0.32, 0.29],
    [0.34, 0.65, 1],
    [0.9, 0.93, 0.95],
  ],
  tagFill: [0.13, 0.77, 0.37],
  edge: [0.45, 0.49, 0.58],
  label: "#c9d1d9",
  background: "#101514",
  backgroundRgb: [0.06, 0.08, 0.08],
  light: false,
  hoverFill: [0.3, 0.76, 1],
  hoverRing: [0.9, 0.93, 0.95],
};
/** sRGB relative luminance (WCAG), from a 0..1 triple. */
function luminance(rgb: [number, number, number]): number {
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

  const resolve = (
    name: string,
    fallback: string,
  ): [number, number, number] => {
    probe.style.color = fallback;
    probe.style.color = `var(${name}, ${fallback})`;
    const computed = getComputedStyle(probe).color;
    const m = computed.match(/[\d.]+/g);
    if (!m || m.length < 3 || Number(m[0]) + Number(m[1]) + Number(m[2]) < 30) {
      probe.style.color = fallback;
      const fb = getComputedStyle(probe).color.match(/[\d.]+/g);
      return fb
        ? [Number(fb[0]) / 255, Number(fb[1]) / 255, Number(fb[2]) / 255]
        : [0.55, 0.58, 0.65];
    }
    return [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255];
  };
  const resolveCss = (name: string, fallback: string): string => {
    probe.style.color = fallback;
    probe.style.color = `var(${name}, ${fallback})`;
    return getComputedStyle(probe).color || fallback;
  };
  const colors: ThemeColors = {
    note: resolve("--sat-graph-node", "#8a8f9e"),
    attachment: resolve("--sat-graph-attachment", "#f59e0b"),
    unresolved: resolve("--sat-graph-unresolved", "#636876"),
    focused: resolve("--sat-graph-node-focused", "#8a8f9e"),
    tag: [
      resolve("--sat-accent-fill", "#4cc2ff"),
      resolve("--sat-state-success", "#3fb950"),
      resolve("--sat-state-warning", "#d29922"),
      resolve("--sat-state-danger", "#f85149"),
      resolve("--sat-state-info", "#58a6ff"),
      resolve("--sat-text-primary", "#e6edf3"),
    ],
    tagFill: resolve("--sat-graph-tag", "#22c55e"),
    edge: resolve("--sat-graph-edge", "#64748b"),
    label: resolveCss("--sat-graph-label", "#e6edf3"),
    background: resolveCss("--sat-graph-background", "#101514"),
    backgroundRgb: resolve("--sat-graph-background", "#101514"),
    light: luminance(resolve("--sat-graph-background", "#101514")) > 0.5,
    hoverFill: resolve("--sat-graph-hover-fill", "#4cc2ff"),
    hoverRing: resolve("--sat-graph-hover-ring", "#ff6a00"),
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
/** Drawn RGB triple for a full-graph node under the current color mode. */
function colorFor(full: number, ctx: ColorContext): [number, number, number] {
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
  // Obsidian's type colours apply regardless of the color mode: tags are the
  // green tag role, unresolved links the faint role, attachments the yellow
  // role. The "single" mode below only unifies note-like nodes.
  if (ctx.isTag[full]) return tc.tagFill;
  if (ctx.isUnresolved?.[full]) {
    // Obsidian's color-fill-unresolved carries opacity 0.5; the colour buffer
    // is RGB-only, so composite it over the canvas background here.
    const f = tc.unresolved;
    const bg = tc.backgroundRgb;
    return [
      f[0] * 0.5 + bg[0] * 0.5,
      f[1] * 0.5 + bg[1] * 0.5,
      f[2] * 0.5 + bg[2] * 0.5,
    ];
  }
  if (ctx.attach[full]) return tc.attachment;
  const mode = ctx.mode;
  if (ctx.isFolder[full]) {
    // Folders take the note treatment everywhere except the "folder" color
    // mode, where they are the grouping key (hashed by their own path).
    if (mode !== "folder") return tc.note;
    const path = ctx.paths[full] ?? "";
    let hash = 0;
    for (const char of path) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return tc.tag[hash % tc.tag.length];
  }
  if (mode === "single") return tc.note;
  if (mode === "cluster" && ctx.clusterCount > 1) {
    const c = ctx.cluster[full] ?? 0;
    return tc.tag[c % tc.tag.length];
  }
  if (mode === "tag") {
    const ts = ctx.tags[full];
    if (ts && ts.length) {
      let h = 0;
      for (const c of ts[0]) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      return tc.tag[h % tc.tag.length];
    }
  }
  if (mode === "folder") {
    const p = ctx.paths[full] ?? "";
    const seg = segmentsOf(p);
    const folder = seg.length > 1 ? seg[0] : "";
    if (folder) {
      let h = 0;
      for (const c of folder) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      return tc.tag[h % tc.tag.length];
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
