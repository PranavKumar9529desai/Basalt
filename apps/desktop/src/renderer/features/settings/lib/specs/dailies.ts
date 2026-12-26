import type { SettingItemSpec } from "../../types";

/**
 * Daily notes core-plugin specs (ADR-030 §1 (Settings Tab Registry) / spec §5).
 */
export const DAILIES_SPECS: readonly SettingItemSpec[] = Object.freeze([
  {
    key: "dailyNotesFolder",
    name: "Daily notes folder",
    description:
      "Where new daily notes are created. Use a nested path (e.g. Journal/2026) to organize by month or year.",
    type: "text",
    placeholder: "Daily",
    keywords: ["daily", "folder", "journal"],
  },
  {
    key: "dailyNoteDateFormat",
    name: "Date format",
    description:
      "File-name pattern for daily notes. Moment-style tokens (YYYY, MMM, DD); slashes create subfolders.",
    type: "text",
    placeholder: "YYYY-MM-DD",
    keywords: ["date", "format", "filename"],
  },
  {
    key: "dailyNoteTemplate",
    name: "Template",
    description:
      "Template applied to new daily notes: a file in the template folder or a vault-relative path (as Obsidian imports it). Leave empty for a blank note.",
    type: "text",
    placeholder: "Empty — start with a blank note",
    keywords: ["template", "daily"],
  },
  {
    key: "calendarWeekStart",
    name: "Calendar week starts on",
    description:
      "First day of the week in the calendar sidebar. 'Auto' follows your system locale.",
    type: "dropdown",
    options: [
      { label: "Auto (locale)", value: "auto" },
      { label: "Sunday", value: "0" },
      { label: "Monday", value: "1" },
      { label: "Saturday", value: "6" },
    ],
    keywords: ["calendar", "week", "start", "locale"],
  },
  {
    key: "calendarShowWeekNumbers",
    name: "Show week numbers",
    description: "Display ISO week numbers in the calendar sidebar.",
    type: "toggle",
    keywords: ["calendar", "week", "numbers"],
  },
]);
