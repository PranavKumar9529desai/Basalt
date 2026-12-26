/**
 * What a `![[…]]` note embed points at and whether this surface may render
 * it: target resolution, section slicing and the ancestor/depth guard.
 * Pure helpers only — the widget owns chrome and the nested surface.
 */
import { Text } from "@codemirror/state";
import {
  basenameWithoutMd,
  extensionOf,
  isCalendarPath,
  isDrawingPath,
  isKanbanPath,
  isMarkdownPath,
} from "@workspace/utils/pure";
import { bodyStart } from "../frontmatter/body-start";
import { parseWikiLinkTarget } from "../syntax/wiki-target";
import type { SubpathResolver } from "../types";
import type { BlockHost, BlockSource, NoteEmbedContext } from "./contract";

/** Embeds nested deeper than this stop and render their fallback card. */
export const NOTE_EMBED_MAX_DEPTH = 3;

export type NoteEmbedFallbackReason =
  | "cycle"
  | "depth"
  | "missing"
  | "missing-section"
  | "unresolved";

const FALLBACK_MESSAGE: Record<NoteEmbedFallbackReason, string> = {
  cycle: "Embed cycle",
  depth: "Embed depth limit",
  missing: "Note not found",
  "missing-section": "Section not found",
  unresolved: "Note not found",
};

export function fallbackMessage(reason: NoteEmbedFallbackReason): string {
  return FALLBACK_MESSAGE[reason];
}

/** A load that cannot render its target; `reason` drives the fallback card. */
export class NoteEmbedError extends Error {
  constructor(readonly reason: NoteEmbedFallbackReason) {
    super(FALLBACK_MESSAGE[reason]);
    this.name = "NoteEmbedError";
  }
}

export interface NoteEmbedTarget {
  /** Target spelling without alias/subpath; empty for a same-note embed. */
  raw: string;
  subpath: string;
  /** Resolved vault path, `null` when the target does not exist (yet). */
  path: string | null;
  label: string;
}

/** A markdown-backed note, excluding the document kinds with their own leaf
 *  surfaces (drawing, kanban, calendar) that resolve as notes in the tree. */
export function isEmbeddableNotePath(path: string): boolean {
  return (
    isMarkdownPath(path) &&
    !isDrawingPath(path) &&
    !isKanbanPath(path) &&
    !isCalendarPath(path)
  );
}

/** Targets that can only mean a note when no resolved leaf kind is available:
 *  extensionless or markdown. Media and drawings keep their existing chip/card
 *  paths. Resolved targets branch on `leafKind` instead. */
export function isNoteLikeTarget(target: string): boolean {
  if (!target) return false;
  if (isDrawingPath(target) || isKanbanPath(target) || isCalendarPath(target)) {
    return false;
  }
  return extensionOf(target) === "" || isEmbeddableNotePath(target);
}

/** Ancestor note paths for this surface, outermost first. */
export function embedAncestors(host: BlockHost): readonly string[] {
  if (host.noteEmbedContext) return host.noteEmbedContext.ancestors;
  const source = host.sourcePath?.() ?? null;
  return source ? [source] : [];
}

export function embedDepth(host: BlockHost): number {
  return host.noteEmbedContext?.depth ?? 0;
}

/** Why a target cannot render here, or `null` when it may. */
export function embedBlockReason(
  path: string,
  host: BlockHost,
): "cycle" | "depth" | null {
  if (embedDepth(host) >= NOTE_EMBED_MAX_DEPTH) return "depth";
  return embedAncestors(host).includes(path) ? "cycle" : null;
}

/** Context handed to the nested surface: this target joins the ancestor set. */
export function childEmbedContext(
  host: BlockHost,
  path: string,
): NoteEmbedContext {
  return {
    ancestors: [...embedAncestors(host), path],
    depth: embedDepth(host) + 1,
  };
}

/** Resolve the embed's target against the vault tree. */
export function resolveNoteEmbedTarget(
  source: BlockSource,
  host: BlockHost,
): NoteEmbedTarget | null {
  if (!source.info.startsWith("!")) return null;
  const inner = source.text.replace(/^\[\[/, "").replace(/\]\]$/, "");
  const parsed = parseWikiLinkTarget(inner);
  if (!parsed) return null;
  const resolved = host.findLinkTarget?.(
    parsed.path,
    host.sourcePath?.() ?? undefined,
  );
  const path = resolved?.path ?? null;
  return {
    raw: parsed.path,
    subpath: parsed.subpath ?? "",
    path,
    label: path ? basenameWithoutMd(path) : parsed.path || parsed.subpath || "",
  };
}

/** Note text without its frontmatter block, normalized to LF. */
export function noteBody(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n");
  return normalized.slice(bodyStart(Text.of(normalized.split("\n"))));
}

/** The markdown an embed renders: the whole body, or the resolved section
 *  with block markers dropped and list blocks de-indented (ADR-0145). */
export function sliceNoteSection(
  text: string,
  subpath: string,
  resolve: SubpathResolver | undefined,
): string {
  if (!subpath) return noteBody(text);
  const resolution = resolve?.(text, subpath);
  if (!resolution) throw new NoteEmbedError("missing-section");
  return resolution.text;
}
