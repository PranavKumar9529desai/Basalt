import { getLiveEndpoints } from "../session/liveEndpoints";
import { expectSuccess } from "@workspace/platform";
import { normalizePath, stemOf } from "@workspace/utils/pure";
import { getHostPresentation } from "../app/hostPresentation";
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
import { resolveWeekStart } from "../../features/calendar";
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
        folder: getHostPresentation().settingsData.get("dailyNotesFolder") || "Daily",
        format: getHostPresentation().settingsData.get("dailyNoteDateFormat") || DEFAULT_DATE_FORMAT,
        template: getHostPresentation().settingsData.get("dailyNoteTemplate") || "",
      };
    case "weekly":
      return {
        enabled: getHostPresentation().settingsData.get("weeklyNotesEnabled") ?? true,
        folder: getHostPresentation().settingsData.get("weeklyNotesFolder") || "Weekly",
        format: getHostPresentation().settingsData.get("weeklyNoteFormat") || DEFAULT_WEEKLY_FORMAT,
        template: getHostPresentation().settingsData.get("weeklyNoteTemplate") || "",
      };
    case "monthly":
      return {
        enabled: getHostPresentation().settingsData.get("monthlyNotesEnabled") ?? true,
        folder: getHostPresentation().settingsData.get("monthlyNotesFolder") || "Monthly",
        format: getHostPresentation().settingsData.get("monthlyNoteFormat") || DEFAULT_MONTHLY_FORMAT,
        template: getHostPresentation().settingsData.get("monthlyNoteTemplate") || "",
      };
    case "quarterly":
      return {
        enabled: getHostPresentation().settingsData.get("quarterlyNotesEnabled") ?? true,
        folder: getHostPresentation().settingsData.get("quarterlyNotesFolder") || "Quarterly",
        format: getHostPresentation().settingsData.get("quarterlyNoteFormat") || DEFAULT_QUARTERLY_FORMAT,
        template: getHostPresentation().settingsData.get("quarterlyNoteTemplate") || "",
      };
    case "yearly":
      return {
        enabled: getHostPresentation().settingsData.get("yearlyNotesEnabled") ?? true,
        folder: getHostPresentation().settingsData.get("yearlyNotesFolder") || "Yearly",
        format: getHostPresentation().settingsData.get("yearlyNoteFormat") || DEFAULT_YEARLY_FORMAT,
        template: getHostPresentation().settingsData.get("yearlyNoteTemplate") || "",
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
      const raw = await getLiveEndpoints().queries
        .read_template({
          name: config.template,
        })
        .then(expectSuccess);
      const weekStartSetting = getHostPresentation().settingsData.get("calendarWeekStart");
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

  const result = await getLiveEndpoints().queries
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

const PERIOD_PRIORITIES: readonly Periodicity[] = Object.freeze([
  "daily",
  "weekly",
  "quarterly",
  "monthly",
  "yearly",
]);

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
      const outcome = await getLiveEndpoints().bulk.get_vault_tree({});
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
