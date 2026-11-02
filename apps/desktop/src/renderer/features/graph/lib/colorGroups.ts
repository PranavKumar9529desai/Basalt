/**
 * Priority query-based color group engine for the graph view.
 *
 * Evaluates user-defined rules in priority order. The first rule whose query
 * matches a node's tags/paths wins; unmatched nodes fall back to the current
 * color mode.
 */

import { parseQuery, nodeMatchesQuery } from "./filters";
import type { GraphColorGroup, GraphData } from "../types";

/** Convert a hex or numeric RGB colour to [r, g, b] in 0..1. */
function toRgb01(value: string): [number, number, number] | null {
  let h = value.trim();
  if (!h) return null;

  if (h.startsWith("#")) {
    // Expand 3-digit shorthand (#fff -> #ffffff) before parsing.
    if (h.length === 4) {
      h = "#" + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    }
    const n = parseInt(h.slice(1), 16);
    if (Number.isNaN(n)) return null;
    return [
      ((n >> 16) & 255) / 255,
      ((n >> 8) & 255) / 255,
      (n & 255) / 255,
    ];
  }

  const m = h.match(/[\d.]+/g);
  if (!m || m.length < 3) return null;
  return [
    parseFloat(m[0]) / 255,
    parseFloat(m[1]) / 255,
    parseFloat(m[2]) / 255,
  ];
}

/**
 * Returns the RGB colour for node `i` according to the first matching
 * colour group, or `null` when no group matches.
 */
export function evaluateColorGroups(
  i: number,
  groups: GraphColorGroup[],
  data: Pick<GraphData, "tags" | "paths" | "isTag">,
): [number, number, number] | null {
  for (const group of groups) {
    const tokens = parseQuery(group.query);
    if (!nodeMatchesQuery(i, tokens, data)) continue;

    const rgb = toRgb01(group.color);
    if (rgb) return rgb;
  }
  return null;
}
