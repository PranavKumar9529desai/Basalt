// Query parsing + per-node visibility filtering for the graph leaf (ADR-043
// §3 graph split). Pure: given the full-graph arrays and the query, returns
// the subset of full indices passing the tag:/path:/text filter and the
// orphan/attachment display toggles.
export interface FilterTokens {
  tagToks: string[];
  negTagToks: string[];
  pathToks: string[];
  negPathToks: string[];
  textToks: string[];
  negTextToks: string[];
}

export function parseQuery(query: string): FilterTokens {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const tagToks: string[] = [];
  const negTagToks: string[] = [];
  const pathToks: string[] = [];
  const negPathToks: string[] = [];
  const textToks: string[] = [];
  const negTextToks: string[] = [];
  for (const t of tokens) {
    if (t.startsWith("-tag:")) negTagToks.push(t.slice(5).replace(/^#/, ""));
    else if (t.startsWith("tag:")) tagToks.push(t.slice(4).replace(/^#/, ""));
    else if (t.startsWith("-path:")) negPathToks.push(t.slice(6));
    else if (t.startsWith("path:")) pathToks.push(t.slice(5));
    else if (t.startsWith("-") && t.length > 1) negTextToks.push(t.slice(1));
    else if (t.startsWith("#") && t.length > 1) tagToks.push(t.slice(1));
    else textToks.push(t);
  }
  return { tagToks, negTagToks, pathToks, negPathToks, textToks, negTextToks };
}

import { stemOf } from "@workspace/ui";

interface FilterContext {
  paths: string[];
  tags: string[][];
  isTag: boolean[];
  isFolder: boolean[];
  isUnresolved?: boolean[];
  adj: number[][];
  attach: boolean[];
  showOrphans: boolean;
  showTags: boolean;
  showFolders: boolean;
  showAttach: boolean;
  hideUnresolved?: boolean;
}

/** Test if a node matches query tokens (used by filters and color groups). */
export function nodeMatchesQuery(
  i: number,
  tokens: FilterTokens,
  ctx: {
    paths: string[];
    tags: string[][];
    isTag: boolean[];
  },
): boolean {
  const isTag = ctx.isTag[i];
  const p = ctx.paths[i]?.toLowerCase() ?? "";
  const name = stemOf(p);
  const ts = ctx.tags[i] ?? [];

  if (tokens.negPathToks.length && tokens.negPathToks.some((tok) => p.includes(tok)))
    return false;
  if (
    tokens.negTagToks.length &&
    tokens.negTagToks.some((tok) => ts.some((x) => x.toLowerCase().includes(tok)))
  )
    return false;
  if (tokens.negTextToks.length && tokens.negTextToks.some((tok) => name.includes(tok)))
    return false;

  if (isTag) {
    if (
      tokens.tagToks.length === 0 &&
      tokens.pathToks.length === 0 &&
      tokens.textToks.length === 0
    )
      return true;
    if (tokens.tagToks.length)
      return tokens.tagToks.every((tok) => p.includes(tok));
    return false;
  }

  if (tokens.pathToks.length && !tokens.pathToks.every((tok) => p.includes(tok)))
    return false;
  if (
    tokens.tagToks.length &&
    !tokens.tagToks.every((tok) => ts.some((x) => x.toLowerCase().includes(tok)))
  )
    return false;
  if (tokens.textToks.length && !tokens.textToks.every((tok) => name.includes(tok)))
    return false;
  return true;
}

/** Full indices passing the query filter AND the display toggles. */
export function buildVisible(query: string, ctx: FilterContext): number[] {
  const tokens = parseQuery(query);
  const passFilter = (i: number): boolean => nodeMatchesQuery(i, tokens, ctx);
  const visible: number[] = [];
  for (let i = 0; i < ctx.paths.length; i++) {
    if (!passFilter(i)) continue;
    if (!ctx.showTags && ctx.isTag[i] && tokens.tagToks.length === 0) continue;
    if (!ctx.showFolders && ctx.isFolder[i]) continue;
    if (!ctx.showOrphans && ctx.adj[i].length === 0) continue;
    if (!ctx.showAttach && ctx.attach[i]) continue;
    if (ctx.hideUnresolved && ctx.isUnresolved?.[i]) continue;
    visible.push(i);
  }
  return visible;
}
