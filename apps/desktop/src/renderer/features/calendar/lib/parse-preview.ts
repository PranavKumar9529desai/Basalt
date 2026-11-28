import { expectSuccess, queries } from "@workspace/platform";
import type { CalendarModel } from "../types";

/**
 * Parse calendar text without touching disk: the surface already holds the file
 * (the shell loaded it for the preview), so this crosses IPC for the parse only.
 */
export function parseCalendarPreview(content: string): Promise<CalendarModel> {
  return queries.parse_calendar_content({ content }).then(expectSuccess);
}
