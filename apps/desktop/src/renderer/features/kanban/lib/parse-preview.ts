import { expectSuccess, queries } from "@workspace/platform";
import type { KanbanBoard } from "../types";

/**
 * Parse board text without touching disk: the surface already holds the file
 * (the shell loaded it for the preview), so this crosses IPC for the parse only.
 */
export function parseKanbanPreview(content: string): Promise<KanbanBoard> {
  return queries.parse_kanban_content({ content }).then(expectSuccess);
}
