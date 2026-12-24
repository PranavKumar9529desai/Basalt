import { expectSuccess } from "@workspace/platform";
import { getSharedEndpoints } from "../session/bootTransport";
import { normalizePath, stemOf } from "@workspace/utils/pure";
import { getSetting } from "../../features/settings";
import {
  expandPeriodicTemplate,
  formatDate,
  parsePeriodicFilename,
  stepDate,
  findNextChronologicalNote,
  findPrevChronologicalNote,
  DEFAULT_DATE_FORMAT,
  DEFAULT_WEEKLY_FORMAT,
  DEFAULT_MONTHLY_FORMAT,
  DEFAULT_QUARTERLY_FORMAT,
  DEFAULT_YEARLY_FORMAT,
  type Periodicity,
  type PeriodicConfig,
} from "../../features/templates";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): pure helper import avoids calendar barrel pulling CalendarView/ui-popup into boot graph
import { resolveWeekStart } from "../../features/calendar/lib/resolveWeekStart";
import { resolveActiveTab } from "../actions/activeEditor";
import { decodeBinaryTree } from "../../features/vault";
import type { FlatTreeNode } from "../../features/vault/types";

/**
 * Resolves the configuration (folder, format, template, enabled) for a given periodicity.
 */
function resolvePeriodicConfig(period: Periodicity): PeriodicConfig {
  switch (period) {
    case "daily":
      return {
        enabled: true,
        folder: getSetting("dailyNotesFolder") || "Daily",
        format: getSetting("dailyNoteDateFormat") || DEFAULT_DATE_FORMAT,
        template: getSetting("dailyNoteTemplate") || "",
      };
    case "weekly":
      return {
        enabled: getSetting("weeklyNotesEnabled") ?? true,
        folder: getSetting("weeklyNotesFolder") || "Weekly",
        format: getSetting("weeklyNoteFormat") || DEFAULT_WEEKLY_FORMAT,
        template: getSetting("weeklyNoteTemplate") || "",
      };
    case "monthly":
      return {
        enabled: getSetting("monthlyNotesEnabled") ?? true,
        folder: getSetting("monthlyNotesFolder") || "Monthly",
        format: getSetting("monthlyNoteFormat") || DEFAULT_MONTHLY_FORMAT,
        template: getSetting("monthlyNoteTemplate") || "",
      };
    case "quarterly":
      return {
        enabled: getSetting("quarterlyNotesEnabled") ?? true,
        folder: getSetting("quarterlyNotesFolder") || "Quarterly",
        format: getSetting("quarterlyNoteFormat") || DEFAULT_QUARTERLY_FORMAT,
        template: getSetting("quarterlyNoteTemplate") || "",
      };
    case "yearly":
      return {
        enabled: getSetting("yearlyNotesEnabled") ?? true,
        folder: getSetting("yearlyNotesFolder") || "Yearly",
        format: getSetting("yearlyNoteFormat") || DEFAULT_YEARLY_FORMAT,
        template: getSetting("yearlyNoteTemplate") || "",
      };
  }
}

/**
 * Opens (or creates) a periodic note at the given cadence and date.
 * Reuses the generic backend open_daily_note command.
 */
export async function openPeriodicNoteAt(
  period: Periodicity,
  date: Date,
  openNote: (path: string, line?: number) => void,
): Promise<string | null> {
  const config = resolvePeriodicConfig(period);
  const fileName = formatDate(date, config.format);
  const title = stemOf(fileName) || fileName;

  let content = "";
  if (config.template) {
    try {
      const raw = await getSharedEndpoints().queries
        .read_template({
          name: config.template,
        })
        .then(expectSuccess);
      const weekStartSetting = getSetting("calendarWeekStart");
      const weekStartDay = resolveWeekStart(
        weekStartSetting,
        typeof navigator !== "undefined" ? navigator.language : "en",
      );
      content = expandPeriodicTemplate(raw, {
        period,
        anchorDate: date,
        title,
        weekStartDay,
      });
    } catch (err) {
      console.warn(
        `Periodic template "${config.template}" could not be read; creating blank note.`,
        err,
      );
    }
  }

  const result = await getSharedEndpoints().queries
    .open_daily_note({ parent: config.folder, name: fileName, content })
    .then(expectSuccess);
  openNote(result.path);
  return result.path;
}

interface DetectedPeriodicNote {
  period: Periodicity;
  date: Date;
  config: PeriodicConfig;
}

const PERIOD_PRIORITIES: Periodicity[] = [
  "daily",
  "weekly",
  "quarterly",
  "monthly",
  "yearly",
];

/**
 * Detects whether a note path corresponds to a periodic note, and resolves
 * its periodicity and date.
 */
function detectPeriodicNote(path: string): DetectedPeriodicNote | null {
  const normalized = normalizePath(path);

  // First check if path resides within a configured periodic folder.
  for (const period of PERIOD_PRIORITIES) {
    const config = resolvePeriodicConfig(period);
    if (!config.enabled) continue;
    const folder = normalizePath(config.folder);
    const inFolder =
      normalized.includes(`/${folder}/`) ||
      normalized.startsWith(`${folder}/`) ||
      normalized.includes(`/${folder}`);
    if (inFolder) {
      const date = parsePeriodicFilename(normalized, config.format);
      if (date) {
        return { period, date, config };
      }
    }
  }

  // Second check if filename matches format pattern regardless of folder.
  for (const period of PERIOD_PRIORITIES) {
    const config = resolvePeriodicConfig(period);
    if (!config.enabled) continue;
    const date = parsePeriodicFilename(normalized, config.format);
    if (date) {
      return { period, date, config };
    }
  }

  return null;
}

/**
 * Navigates chronologically to the next (+1) or previous (-1) periodic note.
 * Skips missing dates to jump to existing notes; steps 1 cadence if at the edge.
 */
export async function navigatePeriodicNote(
  direction: 1 | -1,
  openNote: (path: string, line?: number) => void,
  treeNodes?: FlatTreeNode[],
): Promise<boolean> {
  const activeTab = resolveActiveTab();
  if (!activeTab || activeTab.viewType !== "markdown") {
    return false;
  }

  const detected = detectPeriodicNote(activeTab.path);
  if (!detected) {
    return false;
  }

  let nodes = treeNodes;
  if (!nodes || nodes.length === 0) {
    try {
      const outcome = await getSharedEndpoints().bulk.get_vault_tree({});
      if (!outcome.ok) {
        console.error("[periodic] get_vault_tree failed:", outcome.error);
        return false;
      }
      nodes = decodeBinaryTree(outcome.value);
    } catch (err) {
      console.error("[periodic] get_vault_tree failed:", err);
      return false;
    }
  }

  // Find all existing notes in the vault matching this period's format.
  const format = detected.config.format;
  const existingNotes: Array<{ path: string; date: Date }> = [];

  for (const node of nodes) {
    if (node.kind !== "file") continue;
    const d = parsePeriodicFilename(node.name, format);
    if (d) {
      existingNotes.push({ path: node.path, date: d });
    }
  }

  existingNotes.sort((a, b) => a.date.getTime() - b.date.getTime());

  if (direction === 1) {
    const next = findNextChronologicalNote(existingNotes, detected.date);
    if (next) {
      openNote(next.path);
      return true;
    }
    const nextDate = stepDate(detected.date, detected.period, 1);
    await openPeriodicNoteAt(detected.period, nextDate, openNote);
    return true;
  }

  const prev = findPrevChronologicalNote(existingNotes, detected.date);
  if (prev) {
    openNote(prev.path);
    return true;
  }
  const prevDate = stepDate(detected.date, detected.period, -1);
  await openPeriodicNoteAt(detected.period, prevDate, openNote);
  return true;
}
