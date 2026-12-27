import type { Completion } from "@codemirror/autocomplete";
import {
  basenameWithoutMd,
  dirname,
  pathWithoutMd,
} from "@workspace/utils/pure";
import type { LinkSuggestion, LinkSuggestionKind } from "../types";
import type { LinkStage } from "./link-accept";

export interface LinkCompletion extends Completion {
  readonly linkKind?: LinkSuggestionKind;
  readonly linkMatch?: readonly number[];
  /** Which part of the link this row writes. */
  readonly stage?: LinkStage;
  /** The create/unresolved row: no target to accept into a subpath or alias. */
  readonly unresolved?: boolean;
}

export interface LinkRow {
  readonly label: string;
  readonly detail?: string;
  readonly kind: LinkSuggestionKind;
  readonly match: readonly number[];
  readonly insert: string;
}

function utf8Bytes(codePoint: number): number {
  return codePoint <= 0x7f
    ? 1
    : codePoint <= 0x7ff
      ? 2
      : codePoint <= 0xffff
        ? 3
        : 4;
}

/** Convert the suggest index's UTF-8 byte offsets into CodeMirror's UTF-16
 *  label ranges, merging adjacent matched characters. */
export function highlightRanges(
  text: string,
  byteOffsets: readonly number[] | undefined,
  query: string,
): readonly number[] {
  const ranges: number[] = [];
  if (byteOffsets && byteOffsets.length > 0) {
    const offsets = [...new Set(byteOffsets)].sort((a, b) => a - b);
    let cursor = 0;
    let byte = 0;
    let offsetIndex = 0;
    while (cursor < text.length && offsetIndex < offsets.length) {
      const codePoint = text.codePointAt(cursor) ?? 0;
      const next = cursor + (codePoint > 0xffff ? 2 : 1);
      const size = utf8Bytes(codePoint);
      let matched = false;
      while (
        offsetIndex < offsets.length &&
        offsets[offsetIndex] < byte + size
      ) {
        if (offsets[offsetIndex] === byte) matched = true;
        offsetIndex += 1;
      }
      if (matched) {
        const lastAt = ranges.length - 2;
        if (lastAt >= 0 && ranges[lastAt + 1] === cursor)
          ranges[lastAt + 1] = next;
        else ranges.push(cursor, next);
      }
      byte += size;
      cursor = next;
    }
    if (ranges.length > 0) return ranges;
  }

  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const haystack = text.toLowerCase();
  let at = haystack.indexOf(needle);
  while (at >= 0) {
    ranges.push(at, at + needle.length);
    at = haystack.indexOf(needle, at + needle.length);
  }
  return ranges;
}

function displayPath(path: string): string {
  return pathWithoutMd(path);
}

/** The text written inside `[[...]]`: shortest unambiguous link key for notes,
 *  trailing slash for folders, extension retained for assets. */
export function canonicalWikilinkTarget(res: LinkSuggestion): string {
  if (res.linkTarget) return res.linkTarget;
  const kind = res.type ?? "note";
  if (kind === "folder") {
    const path = (res.path || res.name).replace(/\\/g, "/").replace(/\/+$/, "");
    return `${path}/`;
  }
  if (kind === "asset") {
    return res.ambiguous ? res.path : (res.title ?? res.name);
  }
  if (res.ambiguous) {
    return res.path ? pathWithoutMd(res.path) : basenameWithoutMd(res.name);
  }
  return res.title ?? basenameWithoutMd(res.name);
}

export function linkRow(res: LinkSuggestion, query: string): LinkRow {
  const kind = res.type ?? "note";
  const title =
    res.title ?? (kind === "note" ? basenameWithoutMd(res.name) : res.name);
  const pathQuery = query.includes("/") || query.includes("\\");
  const pathBasis = res.indicesBasis === "path" || pathQuery;
  const label = pathBasis ? displayPath(res.path) : title;
  const folder = res.folder ?? dirname(res.path);
  return {
    label,
    detail: pathBasis ? undefined : folder || undefined,
    kind,
    match: highlightRanges(label, res.indices, query),
    insert: canonicalWikilinkTarget(res),
  };
}
