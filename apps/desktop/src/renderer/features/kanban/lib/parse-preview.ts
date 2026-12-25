import { expectSuccess, type EndpointTables } from "@workspace/platform";
import type { KanbanBoard } from "../types";

/** Parse board text through the injected endpoint table. */
export function parseKanbanPreview(
  content: string,
  endpoints: EndpointTables,
): Promise<KanbanBoard> {
  return endpoints.queries
    .parse_kanban_content({ content })
    .then(expectSuccess);
}
