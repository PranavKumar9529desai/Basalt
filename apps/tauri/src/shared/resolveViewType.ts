/**
 * Resolves the document surface type a path or node opens as.
 *
 * Evaluation hierarchy:
 *   1. Explicit/indexed leafKind — consumed synchronously when provided by
 *      the tree or cached metadata.
 *   2. The viewRegistry extension table.
 *   3. Backend inspection fallback (invoke "resolve_note_kind") for extensionless
 *      or unknown files without an indexed kind.
 */

import { invoke } from "@tauri-apps/api/core";
import { viewRegistry } from "@workspace/views";
import {
  isCalendarPath,
  isCanvasPath,
  isDrawingPath,
  isKanbanPath,
  isMarkdownPath,
} from "@workspace/ui";

export async function resolveViewType(
  path: string,
  leafKind?: string | null,
): Promise<string> {
  if (path.startsWith("view://")) return path.slice("view://".length);
  if (leafKind) return leafKind;

  const registered = viewRegistry.viewTypeForPath(path);
  if (registered) return registered;

  /*
   * Fallback for unit tests where view registrations haven't fired.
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
