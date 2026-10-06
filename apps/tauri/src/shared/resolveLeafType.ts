/**
 * Resolves the document surface type a path or node opens as.
 *
 * Evaluation hierarchy:
 *   1. Explicit/indexed leafKind — consumed synchronously when provided by
 *      the tree or cached metadata.
 *   2. Canonical extension contracts:
 *      - *.canvas -> "canvas"
 *      - *.excalidraw.md, *.drawing.md, *.excalidraw -> "drawing"
 *      - *.kanban.md, *.kanban -> "kanban"
 *      - *.calendar.md -> "calendar"
 *      - *.md, *.markdown -> "markdown"
 *   3. Registered leaf extensions (viewRegistry/leafRegistry plugins).
 *   4. Backend inspection fallback (invoke "resolve_note_kind") for extensionless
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
  if (isCanvasPath(path)) return "canvas";
  if (isDrawingPath(path)) return "drawing";
  if (isKanbanPath(path)) return "kanban";
  if (isCalendarPath(path)) return "calendar";
  if (isMarkdownPath(path)) return "markdown";

  const registered = leafRegistry.leafTypeForPath(path);
  if (registered) return registered;

  try {
    return await invoke<string>("resolve_note_kind", { path });
  } catch {
    return "markdown";
  }
}
