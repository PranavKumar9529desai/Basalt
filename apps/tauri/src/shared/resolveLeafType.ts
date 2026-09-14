/**
 * Marker-authoritative leaf-type resolution.
 *
 * The leaf registry routes by extension (fast path, zero IO). But drawings
 * and kanban boards renamed to plain names (`carfleet.md`, `board.md`) still
 * carry their markers in frontmatter — extension routing would open them as
 * markdown and show the raw payload as prose. For ambiguous `.md` files we
 * ask Rust (one head read) for the note kind.
 */

import { invoke } from "@tauri-apps/api/core";
import { leafRegistry } from "@workspace/views";

/**
 * Resolve the leaf type for a path: sync extension fast path first; for plain
 * `.md` files the frontmatter marker is the judge. Falls back to `"markdown"`
 * on any classification error (unreadable file, vanished path).
 */
export async function resolveLeafType(path: string): Promise<string> {
  const base = leafRegistry.leafTypeForPath(path) ?? "markdown";
  if (base !== "markdown") return base;
  try {
    return await invoke<string>("resolve_note_kind", { path });
  } catch {
    return "markdown";
  }
}
