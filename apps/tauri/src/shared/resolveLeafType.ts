/**
 * Resolves the document surface type a path or node opens as.
 *
 * Evaluation hierarchy:
 *   1. Explicit/indexed leafKind — consumed synchronously when provided by
 *      the tree or cached metadata.
 *   2. THE leafRegistry extension table (`LEAF_EXTENSIONS`, the single source
 *      both the registry descriptors and the `is<Kind>Path` predicates derive
 *      from). Resolved FIRST because the registry is the extensible authority
 *      (ADR-011): a plugin registering an extension must win, and checking
 *      hardcoded predicates first could only ever shadow it.
 *   3. Backend inspection fallback (invoke "resolve_note_kind") for extensionless
 *      or unknown files without an indexed kind.
 */

import { invoke } from "@tauri-apps/api/core";
import { leafRegistry } from "@workspace/views";
import {
  isCalendarPath,
  isCanvasPath,
  isDrawingPath,
  isKanbanPath,
  isMarkdownPath,
} from "@workspace/ui";

export async function resolveLeafType(
  path: string,
  leafKind?: string | null,
): Promise<string> {
  if (leafKind) return leafKind;

  const registered = leafRegistry.leafTypeForPath(path);
  if (registered) return registered;

  /*
   * The registry table covers every first-party kind, so this only runs when
   * the app-shell registrations have not happened yet (unit tests) or a path
   * matches no registered extension. Keeps the answer stable until the backend
   * fallback can decide.
   */
  if (isDrawingPath(path)) return "drawing";
  if (isKanbanPath(path)) return "kanban";
  if (isCalendarPath(path)) return "calendar";
  if (isCanvasPath(path)) return "canvas";
  if (isMarkdownPath(path)) return "markdown";

  try {
    return await invoke<string>("resolve_note_kind", { path });
  } catch {
    return "markdown";
  }
}
