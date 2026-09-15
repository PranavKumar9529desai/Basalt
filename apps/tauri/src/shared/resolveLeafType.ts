/**
 * Leaf-type resolution (ADR-052).
 *
 * Resolution order:
 *   1. Indexed truth — the `leafKind`/`leaf_kind` payload materialized at
 *      index time by Rust (tree rows, graph snapshot). Zero IO, always
 *      authorative (covers renamed `.md` boards and drawings).
 *   2. Extension fast path — deterministic for non-`.md` files only;
 *      `.md`-suffixed paths NEVER short-circuit on extension, because
 *      frontmatter markers (drawing/kanban) and content markers can
 *      override the extension.
 *   3. Backend resolution — `resolve_note_kind` reads the indexed
 *      classification or falls back to a live content read.
 * Falls back to `"markdown"` on any classification error.
 */

import { invoke } from "@tauri-apps/api/core";
import { leafRegistry } from "@workspace/views";
import { isMarkdownPath } from "@workspace/ui";

export async function resolveLeafType(
  path: string,
  leafKind?: string | null,
): Promise<string> {
  if (leafKind) return leafKind;
  const base = leafRegistry.leafTypeForPath(path) ?? "markdown";
  if (base !== "markdown" && !isMarkdownPath(path)) return base;
  try {
    return await invoke<string>("resolve_note_kind", { path });
  } catch {
    return "markdown";
  }
}
