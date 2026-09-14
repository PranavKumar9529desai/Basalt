import type {
  TaskDisplayOptions,
  TaskFilter,
  TaskSort,
} from "../task-query-types";

export interface ParserState {
  filters: TaskFilter[];
  sorts: TaskSort[];
  groups: string[];
  limit: number | null;
  display: TaskDisplayOptions;
  unsupported: string[];
}
