// Node/edge color derivation from the `--sat-*` theme tokens (ADR-031 §3
// graph split). `readThemeColors` resolves CSS custom properties once per
// theme change; `colorFor` maps a full-graph node to its drawn RGB triple.
//
// Obsidian's `getFillColor()` carries type in the hue: node (muted ink), tag
// (green), attachment (yellow), unresolved (faint at 50% over the canvas),
// focused (text accent). Every type is a disc, so hue never competes with the
// degree-based size. Graph colors resolve from tokens, so a theme swap repaints
// the whole graph in the new palette.
import type { GraphColorMode } from "../types";
import type { GraphColorGroup } from "../types";
import { evaluateColorGroups } from "./colorGroups";
import { segmentsOf } from "@workspace/ui";

type Rgb = [number, number, number];

export interface ThemeColors {
  note: Rgb;
  attachment: Rgb;
  unresolved: Rgb;
  focused: Rgb;
  tag: Rgb;
  series: Rgb[];
  edge: Rgb;
  label: string;
  /** Canvas background as RGB, for the unresolved 50% composite. */
  backgroundRgb: Rgb;
  /** True when that background is light; the graph spends less ink there. */
  light: boolean;
  hoverFill: Rgb;
  hoverRing: Rgb;
}

export const FALLBACK_COLORS: ThemeColors = {
  note: [0.54, 0.56, 0.62],
  attachment: [0.96, 0.62, 0.04],
  unresolved: [0.39, 0.41, 0.46],
  focused: [0.54, 0.56, 0.62],
  tag: [0.13, 0.77, 0.37],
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
  backgroundRgb: [0.06, 0.08, 0.08],
  light: false,
  hoverFill: [1, 0.42, 0],
  hoverRing: [0.58, 0.83, 1],
};

/** sRGB relative luminance (WCAG), from a 0..1 triple. */
function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Standard over-compositing of `fg` at `alpha` on top of `bg`. */
function mixRgb(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return [
    fg[0] * alpha + bg[0] * (1 - alpha),
    fg[1] * alpha + bg[1] * (1 - alpha),
    fg[2] * alpha + bg[2] * (1 - alpha),
  ];
}

export function readThemeColors(): ThemeColors {
  if (typeof document === "undefined") return FALLBACK_COLORS;
  const probe = document.createElement("div");
  probe.style.display = "none";
  (document.body ?? document.documentElement).appendChild(probe);

  /** `rgb()`/`rgba()` → 0..1 triple; `null` for anything the browser did not resolve. */
  const parseRgb = (value: string): Rgb | null => {
    const m =
      /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?/.exec(
        value,
      );
    if (!m) return null;
    // A missing custom property computes to transparent, never to a colour.
    if (m[4] !== undefined && Number(m[4]) === 0) return null;
    return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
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
  const backgroundRgb = resolve("--sat-graph-background", "#101514");
  const colors: ThemeColors = {
    note: resolve("--sat-graph-node", "#8a8f9e"),
    attachment: resolve("--sat-graph-attachment", "#f59e0b"),
    unresolved: resolve("--sat-graph-unresolved", "#636876"),
    focused: resolve("--sat-graph-node-focused", "#8a8f9e"),
    tag: resolve("--sat-graph-tag", "#22c55e"),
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
    backgroundRgb,
    light: luminance(backgroundRgb) > 0.5,
    hoverFill: resolve("--sat-graph-hover-fill", "#ff6a00"),
    hoverRing: resolve("--sat-graph-hover-ring", "#94d5ff"),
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

/** Stable bucket hash for categorical modes. Indexed: a 25k-node rebuild must
 * not allocate one single-character string per path character. */
function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Draw the node in Obsidian's `getFillColor()` priority: focused path, explicit
 * colour group, tag, unresolved, attachment, note fill. Type hues apply in every
 * colour mode; only note-like nodes are bucketed by the categorical series.
 */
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
  if (ctx.isTag[full]) return tc.tag;
  if (ctx.isUnresolved?.[full]) {
    // `color-fill-unresolved` carries opacity 0.5; the colour buffer is
    // RGB-only, so composite it over the canvas background here.
    return mixRgb(tc.unresolved, tc.backgroundRgb, 0.5);
  }
  if (ctx.attach[full]) return tc.attachment;
  // Folders have no Obsidian type; they take the note ink and are a bucket only
  // in the folder colour mode.
  if (ctx.isFolder[full]) {
    return ctx.mode === "folder"
      ? tc.series[hashString(ctx.paths[full] ?? "") % tc.series.length]
      : tc.note;
  }
  const series = tc.series;
  switch (ctx.mode) {
    case "cluster":
      return ctx.clusterCount > 1
        ? series[(ctx.cluster[full] ?? 0) % series.length]
        : tc.note;
    case "tag": {
      const tags = ctx.tags[full];
      return tags?.length
        ? series[hashString(tags[0]) % series.length]
        : tc.note;
    }
    case "folder": {
      const segments = segmentsOf(ctx.paths[full] ?? "");
      const folder = segments.length > 1 ? segments[0] : "";
      return folder ? series[hashString(folder) % series.length] : tc.note;
    }
    default:
      return tc.note;
  }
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
