import { invoke } from "@tauri-apps/api/core";
import type { CalendarModel } from "../types";

/**
 * Parse calendar text without touching disk: the surface already holds the file
 * (the shell loaded it for the preview), so this crosses IPC for the parse only.
 */
export function parseCalendarPreview(content: string): Promise<CalendarModel> {
  return invoke<CalendarModel>("parse_calendar_content", { content });
}
