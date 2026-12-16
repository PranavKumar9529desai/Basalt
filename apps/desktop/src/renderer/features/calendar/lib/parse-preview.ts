import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import type { CalendarModel } from "../types";

/**
 * Parse calendar text without touching disk: the surface already holds the file
 * (the shell loaded it for the preview), so this crosses IPC for the parse only.
 */
export function parseCalendarPreview(content: string): Promise<CalendarModel> {
  return getViewEndpoints()
    .queries.parse_calendar_content({ content })
    .then(expectSuccess);
}
