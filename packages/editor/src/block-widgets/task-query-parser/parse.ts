import type { ParsedTaskQuery } from "../task-query-types";
import { DEFAULT_TASK_DISPLAY } from "../task-query-types";
import { splitInstructionChunks, splitInstructions } from "./chunking";
import { parseDisplayLine } from "./display";
import {
  parseDateFilter,
  parseDependencyFilter,
  parsePriorityFilter,
  parseRecurrenceFilter,
  parseStatusFilter,
  parseTextFilter,
} from "./filters";
import { parseGroupLine, parseLimitLine, parseSortLine } from "./sorting";
import type { ParserState } from "./types";

/**
 * Parse a ```tasks block body into an engine query + display options.
 * One-line and per-line instructions mix freely ([`splitInstructionChunks`]);
 * unrecognized instructions are collected (not fatal) and surfaced via
 * `unsupported` so the widget can show an explain footer.
 */
export function parseTaskQuery(
  body: string,
  now: Date = new Date(),
): ParsedTaskQuery {
  const state: ParserState = {
    filters: [],
    sorts: [],
    groups: [],
    limit: null,
    display: { ...DEFAULT_TASK_DISPLAY },
    unsupported: [],
  };

  for (const line of splitInstructions(body)) {
    const chunks = splitInstructionChunks(line, now);
    if (!chunks) {
      state.unsupported.push(line);
      continue;
    }
    for (const chunk of chunks) {
      const handled =
        parseStatusFilter(chunk, state) ||
        parsePriorityFilter(chunk, state) ||
        parseDateFilter(chunk, state, now) ||
        parseTextFilter(chunk, state) ||
        parseRecurrenceFilter(chunk, state) ||
        parseDependencyFilter(chunk, state) ||
        parseSortLine(chunk, state) ||
        parseGroupLine(chunk, state) ||
        parseLimitLine(chunk, state) ||
        parseDisplayLine(chunk, state);
      if (!handled) {
        state.unsupported.push(chunk);
      }
    }
  }

  return {
    query: {
      filters: state.filters,
      sorts: state.sorts,
      groups: state.groups,
      limit: state.limit,
    },
    display: state.display,
    unsupported: state.unsupported,
  };
}
