// Node/edge color derivation from the `--sat-*` theme tokens (ADR-043 §3
// graph split). `readThemeColors` resolves CSS custom properties once per
// theme change; `paintFor` maps a full-graph node to its drawn RGB and alpha.
//
// Obsidian's `getFillColor()` carries type in the hue: node (muted ink), tag
// (green), attachment (yellow), unresolved (faint at 0.5 alpha), focused (text
// accent). Every type is a disc, so hue never competes with the degree-based
// size. Graph colors resolve from tokens, so a theme swap repaints the whole
// graph in the new palette.
import type { GraphColorGroup } from "../types";

type Rgb = [number, number, number];

/** Parse a CSS hex (`#rgb` / `#rrggbb`) or `rgb()/rgba()` color into 0..1 RGB. */
export function parseCssColor01(color: string): Rgb | null {
  const s = color.trim();
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      const r = Number.parseInt(hex[0] + hex[0], 16);
      const g = Number.parseInt(hex[1] + hex[1], 16);
      const b = Number.parseInt(hex[2] + hex[2], 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return [r / 255, g / 255, b / 255];
      }
      return null;
    }
    if (hex.length >= 6) {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return [r / 255, g / 255, b / 255];
      }
      return null;
    }
    return null;
  }
  const m =
    /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?/.exec(
      s,
    );
  if (!m) return null;
  if (m[4] !== undefined && Number(m[4]) === 0) return null;
  return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
}

export interface ThemeColors {
  note: Rgb;
  attachment: Rgb;
  unresolved: Rgb;
  focused: Rgb;
  tag: Rgb;
  series: Rgb[];
  edge: Rgb;
  label: string;
  labelAlpha: number;
  backgroundCss: string;
  /** True when the background is light; the graph spends less ink there. */
  light: boolean;
  hoverFill: Rgb;
  hoverRing: Rgb;
}

export const FALLBACK_COLORS: ThemeColors = Object.freeze<ThemeColors>({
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
  labelAlpha: 1,
  backgroundCss: "#101514",
  light: false,
  hoverFill: [1, 0.42, 0],
  hoverRing: [0.58, 0.83, 1],
});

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
  const resolveOpacity = (name: string, fallback: string): number => {
    probe.style.opacity = fallback;
    probe.style.opacity = `var(${name}, ${fallback})`;
    const value = Number.parseFloat(getComputedStyle(probe).opacity);
    return Number.isFinite(value) ? value : 1;
  };
  const backgroundRgb = resolve("--sat-graph-background", "#101514");
  const light = luminance(backgroundRgb) > 0.5;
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
    label: resolveCss("--sat-graph-label", light ? "#1f2328" : "#f2f4f8"),
    labelAlpha: resolveOpacity("--sat-graph-label-opacity", "1"),
    backgroundCss: resolveCss(
      "--sat-graph-background",
      light ? "#ffffff" : "#101514",
    ),
    light,
    hoverFill: resolve("--sat-graph-hover-fill", "#ff6a00"),
    hoverRing: resolve("--sat-graph-hover-ring", "#94d5ff"),
  };
  probe.parentNode?.removeChild(probe);
  return colors;
}

export interface ColorContext {
  colors: ThemeColors;
  isTag: boolean[];
  isUnresolved?: boolean[];
  focusedPath?: string | null;
  paths: string[];
  attach: boolean[];
  colorGroupIndices?: Uint8Array;
  colorGroups?: GraphColorGroup[];
}

interface NodePaint {
  color: Rgb;
  /** 0.5 only for unresolved ghosts; every other rule yields opaque ink. */
  alpha: number;
}

/**
 * Node paint in Obsidian's `getFillColor()` priority: focused path, explicit
 * colour group, tag, unresolved, attachment, note fill. Colour and alpha come
 * from the same priority, so a colour-group override is opaque even on an
 * unresolved node (as Obsidian's explicit color is).
 */
function paintFor(full: number, ctx: ColorContext): NodePaint {
  const tc = ctx.colors;
  if (ctx.focusedPath && ctx.paths[full] === ctx.focusedPath) {
    return { color: tc.focused, alpha: 1 };
  }
  // Priority: Rust-evaluated color group index (0..254; 255 = unmatched).
  if (ctx.colorGroups?.length && ctx.colorGroupIndices) {
    const idx = ctx.colorGroupIndices[full];
    if (idx !== undefined && idx < 255) {
      const hex = ctx.colorGroups[idx]?.color;
      const parsed = hex ? parseCssColor01(hex) : null;
      if (parsed) return { color: parsed, alpha: 1 };
    }
  }
  if (ctx.isTag[full]) return { color: tc.tag, alpha: 1 };
  // `color-fill-unresolved` is text.faint at opacity 0.5; the alpha travels
  // separately so links behind the ghost stay visible.
  if (ctx.isUnresolved?.[full]) return { color: tc.unresolved, alpha: 0.5 };
  if (ctx.attach[full]) return { color: tc.attachment, alpha: 1 };
  return { color: tc.note, alpha: 1 };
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
    const c = paintFor(map[i], colorContext).color;
    cols[i * 3] = c[0];
    cols[i * 3 + 1] = c[1];
    cols[i * 3 + 2] = c[2];
  }
  return cols;
}

/** Per-node type alpha, one float per drawn node (see `paintFor`). */
export function buildAlphaArray(
  map: number[],
  colorContext: ColorContext,
): Float32Array {
  const alphas = new Float32Array(map.length);
  for (let i = 0; i < map.length; i++) {
    alphas[i] = paintFor(map[i], colorContext).alpha;
  }
  return alphas;
}
