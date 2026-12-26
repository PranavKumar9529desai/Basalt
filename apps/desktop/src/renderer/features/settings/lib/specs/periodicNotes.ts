import type { SettingItemSpec } from "../../types";

/**
 * Periodic notes core-plugin specs (Obsidian Periodic Notes parity).
 * Configures folder, filename format, and template for weekly, monthly,
 * quarterly, and yearly notes.
 */
export const PERIODIC_NOTES_SPECS: readonly SettingItemSpec[] = Object.freeze([
  // ── Weekly notes ──────────────────────────────────────────────────────────
  {
    heading: "Weekly notes",
    headingDescription: "Notes covering a single week (default format gggg-[W]ww).",
    key: "weeklyNotesEnabled",
    name: "Enable weekly notes",
    description: "Enable weekly note creation and navigation commands.",
    type: "toggle",
    keywords: ["weekly", "periodic", "enable"],
  },
  {
    key: "weeklyNotesFolder",
    name: "Weekly notes folder",
    description: "Where new weekly notes are created.",
    type: "text",
    placeholder: "Weekly",
    keywords: ["weekly", "folder", "periodic"],
  },
  {
    key: "weeklyNoteFormat",
    name: "Format",
    description:
      "File-name pattern for weekly notes (e.g. gggg-[W]ww for ISO week year and week).",
    type: "text",
    placeholder: "gggg-[W]ww",
    keywords: ["weekly", "format", "filename", "periodic"],
  },
  {
    key: "weeklyNoteTemplate",
    name: "Template",
    description:
      "Template file applied when a new weekly note is created. Supports {{monday}} .. {{sunday}} variables.",
    type: "text",
    placeholder: "Empty — start with a blank note",
    keywords: ["weekly", "template", "periodic"],
  },

  // ── Monthly notes ─────────────────────────────────────────────────────────
  {
    heading: "Monthly notes",
    headingDescription: "Notes covering a single month (default format YYYY-MM).",
    key: "monthlyNotesEnabled",
    name: "Enable monthly notes",
    description: "Enable monthly note creation and navigation commands.",
    type: "toggle",
    keywords: ["monthly", "periodic", "enable"],
  },
  {
    key: "monthlyNotesFolder",
    name: "Monthly notes folder",
    description: "Where new monthly notes are created.",
    type: "text",
    placeholder: "Monthly",
    keywords: ["monthly", "folder", "periodic"],
  },
  {
    key: "monthlyNoteFormat",
    name: "Format",
    description: "File-name pattern for monthly notes.",
    type: "text",
    placeholder: "YYYY-MM",
    keywords: ["monthly", "format", "filename", "periodic"],
  },
  {
    key: "monthlyNoteTemplate",
    name: "Template",
    description:
      "Template file applied when a new monthly note is created.",
    type: "text",
    placeholder: "Empty — start with a blank note",
    keywords: ["monthly", "template", "periodic"],
  },

  // ── Quarterly notes ───────────────────────────────────────────────────────
  {
    heading: "Quarterly notes",
    headingDescription: "Notes covering a single quarter (default format YYYY-[Q]Q).",
    key: "quarterlyNotesEnabled",
    name: "Enable quarterly notes",
    description: "Enable quarterly note creation and navigation commands.",
    type: "toggle",
    keywords: ["quarterly", "periodic", "enable"],
  },
  {
    key: "quarterlyNotesFolder",
    name: "Quarterly notes folder",
    description: "Where new quarterly notes are created.",
    type: "text",
    placeholder: "Quarterly",
    keywords: ["quarterly", "folder", "periodic"],
  },
  {
    key: "quarterlyNoteFormat",
    name: "Format",
    description: "File-name pattern for quarterly notes.",
    type: "text",
    placeholder: "YYYY-[Q]Q",
    keywords: ["quarterly", "format", "filename", "periodic"],
  },
  {
    key: "quarterlyNoteTemplate",
    name: "Template",
    description:
      "Template file applied when a new quarterly note is created.",
    type: "text",
    placeholder: "Empty — start with a blank note",
    keywords: ["quarterly", "template", "periodic"],
  },

  // ── Yearly notes ──────────────────────────────────────────────────────────
  {
    heading: "Yearly notes",
    headingDescription: "Notes covering a single year (default format YYYY).",
    key: "yearlyNotesEnabled",
    name: "Enable yearly notes",
    description: "Enable yearly note creation and navigation commands.",
    type: "toggle",
    keywords: ["yearly", "periodic", "enable"],
  },
  {
    key: "yearlyNotesFolder",
    name: "Yearly notes folder",
    description: "Where new yearly notes are created.",
    type: "text",
    placeholder: "Yearly",
    keywords: ["yearly", "folder", "periodic"],
  },
  {
    key: "yearlyNoteFormat",
    name: "Format",
    description: "File-name pattern for yearly notes.",
    type: "text",
    placeholder: "YYYY",
    keywords: ["yearly", "format", "filename", "periodic"],
  },
  {
    key: "yearlyNoteTemplate",
    name: "Template",
    description:
      "Template file applied when a new yearly note is created.",
    type: "text",
    placeholder: "Empty — start with a blank note",
    keywords: ["yearly", "template", "periodic"],
  },
]);
