import { refreshDqlWidgets } from "./dql-widget";
import { refreshMermaidWidgets } from "./mermaid-widget";
import { refreshTaskQueryWidgets } from "./task-query-widget";

/** Refresh every mounted data-driven block widget after vault data changes. */
export function refreshBlockWidgets(): void {
  refreshTaskQueryWidgets();
  refreshDqlWidgets();
  refreshMermaidWidgets();
}
