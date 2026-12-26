import {
  DEFAULT_DATE_FORMAT,
  DEFAULT_TIME_FORMAT,
  formatDate,
} from "../lib/date-format";
import { getRelativeDayOfWeek } from "./step";
import type { PeriodicContext } from "./types";

const DAY_INDICES: Record<string, number> = Object.freeze({
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
});

/**
 * Matches Obsidian and Periodic Notes variables:
 * `{{title}}`, `{{date}}`, `{{time}}`, and `{{sunday}}` .. `{{saturday}}`,
 * with optional `:format` specifier.
 */
const VARIABLE_RE =
  /\{\{\s*(date|time|title|sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?::\s*([^}]+?))?\s*\}\}/gi;

/**
 * Expands periodic note templates with anchor-date relative day-of-week variables
 * (Obsidian Periodic Notes parity) while preserving standard template behavior.
 */
export function expandPeriodicTemplate(
  template: string,
  ctx: PeriodicContext,
): string {
  return template.replace(
    VARIABLE_RE,
    (match, rawName: string, format?: string) => {
      const name = rawName.toLowerCase();
      if (name === "title") {
        return ctx.title ?? "";
      }
      if (name === "date") {
        return formatDate(
          ctx.anchorDate,
          format?.trim() || ctx.dateFormat || DEFAULT_DATE_FORMAT,
        );
      }
      if (name === "time") {
        return formatDate(
          ctx.anchorDate,
          format?.trim() || ctx.timeFormat || DEFAULT_TIME_FORMAT,
        );
      }
      if (name in DAY_INDICES) {
        const dayIndex = DAY_INDICES[name];
        const targetDate = getRelativeDayOfWeek(
          ctx.anchorDate,
          dayIndex,
          ctx.weekStartDay ?? 1,
        );
        return formatDate(
          targetDate,
          format?.trim() || ctx.dateFormat || DEFAULT_DATE_FORMAT,
        );
      }
      return match;
    },
  );
}
