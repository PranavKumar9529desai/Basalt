import { getLiveEndpoints } from "../session/liveEndpoints";
import { expectSuccess } from "@workspace/platform";
import { normalizePath, stemOf } from "@workspace/utils/pure";
import { getHostPresentation } from "../app/hostPresentation";
import type {
  Periodicity,
  PeriodicConfig,
} from "../../features/templates";
import { resolveCalendarWeekStart } from "../../features/calendar/runtime";
import { resolveActiveTab } from "../actions/activeEditor";
import { decodeVaultBinaryTree } from "../../features/vault/runtime";
import type { FlatTreeNode } from "../../features/vault/types";

type TemplatesPeriodicModule = typeof import("../../features/templates");

async function loadTemplatesPeriodic(): Promise<TemplatesPeriodicModule> {
  return import("../../features/templates");
}

/**
 * Resolves the configuration (folder, format, template, enabled) for a given periodicity.
 */
function resolvePeriodicConfig(
  period: Periodicity,
  defaults: {
    DEFAULT_DATE_FORMAT: string;
    DEFAULT_WEEKLY_FORMAT: string;
    DEFAULT_MONTHLY_FORMAT: string;
    DEFAULT_QUARTERLY_FORMAT: string;
    DEFAULT_YEARLY_FORMAT: string;
  },
): PeriodicConfig {
  switch (period) {
    case "daily":
      return {
        enabled: true,
        folder: getHostPresentation().settingsData.get("dailyNotesFolder") || "Daily",
        format: getHostPresentation().settingsData.get("dailyNoteDateFormat") || defaults.DEFAULT_DATE_FORMAT,
        template: getHostPresentation().settingsData.get("dailyNoteTemplate") || "",
      };
    case "weekly":
      return {
        enabled: getHostPresentation().settingsData.get("weeklyNotesEnabled") ?? true,
        folder: getHostPresentation().settingsData.get("weeklyNotesFolder") || "Weekly",
        format: getHostPresentation().settingsData.get("weeklyNoteFormat") || defaults.DEFAULT_WEEKLY_FORMAT,
        template: getHostPresentation().settingsData.get("weeklyNoteTemplate") || "",
      };
    case "monthly":
      return {
        enabled: getHostPresentation().settingsData.get("monthlyNotesEnabled") ?? true,
        folder: getHostPresentation().settingsData.get("monthlyNotesFolder") || "Monthly",
        format: getHostPresentation().settingsData.get("monthlyNoteFormat") || defaults.DEFAULT_MONTHLY_FORMAT,
        template: getHostPresentation().settingsData.get("monthlyNoteTemplate") || "",
      };
    case "quarterly":
      return {
        enabled: getHostPresentation().settingsData.get("quarterlyNotesEnabled") ?? true,
        folder: getHostPresentation().settingsData.get("quarterlyNotesFolder") || "Quarterly",
        format: getHostPresentation().settingsData.get("quarterlyNoteFormat") || defaults.DEFAULT_QUARTERLY_FORMAT,
        template: getHostPresentation().settingsData.get("quarterlyNoteTemplate") || "",
      };
    case "yearly":
      return {
        enabled: getHostPresentation().settingsData.get("yearlyNotesEnabled") ?? true,
        folder: getHostPresentation().settingsData.get("yearlyNotesFolder") || "Yearly",
        format: getHostPresentation().settingsData.get("yearlyNoteFormat") || defaults.DEFAULT_YEARLY_FORMAT,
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
  const tpl = await loadTemplatesPeriodic();
  const config = resolvePeriodicConfig(period, tpl);
  const fileName = tpl.formatDate(date, config.format);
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
      const weekStartDay = resolveCalendarWeekStart(
        weekStartSetting,
        typeof navigator !== "undefined" ? navigator.language : "en",
      );
      content = tpl.expandPeriodicTemplate(raw, {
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
function detectPeriodicNote(
  path: string,
  tpl: TemplatesPeriodicModule,
): DetectedPeriodicNote | null {
  const normalized = normalizePath(path);

  // First check if path resides within a configured periodic folder.
  for (const period of PERIOD_PRIORITIES) {
    const config = resolvePeriodicConfig(period, tpl);
    if (!config.enabled) continue;
    const folder = normalizePath(config.folder);
    const inFolder =
      normalized.includes(`/${folder}/`) ||
      normalized.startsWith(`${folder}/`) ||
      normalized.includes(`/${folder}`);
    if (inFolder) {
      const date = tpl.parsePeriodicFilename(normalized, config.format);
      if (date) {
        return { period, date, config };
      }
    }
  }

  // Second check if filename matches format pattern regardless of folder.
  for (const period of PERIOD_PRIORITIES) {
    const config = resolvePeriodicConfig(period, tpl);
    if (!config.enabled) continue;
    const date = tpl.parsePeriodicFilename(normalized, config.format);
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

  const tpl = await loadTemplatesPeriodic();
  const detected = detectPeriodicNote(activeTab.path, tpl);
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
      nodes = decodeVaultBinaryTree(outcome.value);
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
    const d = tpl.parsePeriodicFilename(node.name, format);
    if (d) {
      existingNotes.push({ path: node.path, date: d });
    }
  }

  existingNotes.sort((a, b) => a.date.getTime() - b.date.getTime());

  if (direction === 1) {
    const next = tpl.findNextChronologicalNote(existingNotes, detected.date);
    if (next) {
      openNote(next.path);
      return true;
    }
    const nextDate = tpl.stepDate(detected.date, detected.period, 1);
    await openPeriodicNoteAt(detected.period, nextDate, openNote);
    return true;
  }

  const prev = tpl.findPrevChronologicalNote(existingNotes, detected.date);
  if (prev) {
    openNote(prev.path);
    return true;
  }
  const prevDate = tpl.stepDate(detected.date, detected.period, -1);
  await openPeriodicNoteAt(detected.period, prevDate, openNote);
  return true;
}
