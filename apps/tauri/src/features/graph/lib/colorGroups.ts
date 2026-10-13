/**
 * Priority query-based color group engine for the graph view.
 *
 * Evaluates user-defined rules in priority order. The first rule whose query
 * matches a node's tags/paths wins; unmatched nodes fall back to the current
 * color mode.
 */

import { stemOf } from "@workspace/ui";
import type { GraphColorGroup, GraphData } from "../types";

/** Convert a hex or numeric RGB colour to [r, g, b] in 0..1. */
function toRgb01(value: string): [number, number, number] | null {
  const h = value.trim();
  if (!h) return null;

  if (h.startsWith("#")) {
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
 * Test whether a node matches a colour-group query.
 *
 * Supports tags, paths, and plain text. Prefix a term with `-` to exclude it.
 */
export function matchesQuery(
  i: number,
  query: string,
  data: Pick<GraphData, "tags" | "paths" | "isTag">,
): boolean {
  const isTag = data.isTag[i];
  const path = data.paths[i]?.toLowerCase() ?? "";
  const stem = stemOf(path);
  const tags = data.tags[i] ?? [];
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  let posTags: string[] = [];
  let negTags: string[] = [];
  let posPaths: string[] = [];
  let negPaths: string[] = [];
  let textTerms: string[] = [];

  for (const t of tokens) {
    if (t.startsWith("-tag:")) negTags.push(t.slice(5));
    else if (t.startsWith("tag:")) posTags.push(t.slice(4));
    else if (t.startsWith("-path:")) negPaths.push(t.slice(6));
    else if (t.startsWith("path:")) posPaths.push(t.slice(5));
    else if (t.startsWith("-")) negPaths.push(t.slice(1));
    else textTerms.push(t);
  }

  // Exclusion rules are tag-scoped: if any negative tag matches the node, reject.
  if (negTags.some((tok) => tags.some((x) => x.toLowerCase().includes(tok)))) return false;

  if (isTag) {
    if (posTags.length && !posTags.every((tok) => path.includes(tok))) return false;
    return true;
  }

  if (posPaths.length && !posPaths.every((tok) => path.includes(tok))) return false;
  if (negPaths.some((tok) => stem.includes(tok))) return false;
  if (textTerms.length && !textTerms.every((tok) => stem.includes(tok))) return false;

  return true;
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
    if (!matchesQuery(i, group.query, data)) continue;

    const rgb = toRgb01(group.color);
    if (rgb) return rgb;
  }
  return null;
}
