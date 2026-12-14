import {
  normalizePasteMediaFetch,
  type PasteMediaFetchMode,
} from "@workspace/views";
import { expectSuccess, queries, spellcheck } from "@workspace/platform";
import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";

/**
 * Typed settings store: a passive React projection of the merged settings
 * owned by `App.settings` once `bindSettingsClient` connects a client.
 * Reads go through `useSetting("yourKey")`; writes go through
 * `setSetting("yourKey", value)`. New keys join `DEFAULTS` below.
 */

import type { FileSortOrder } from "../../vault/types";

export type { FileSortOrder };
/** Which GPU Chromium should prefer. Applied on the next launch. */
export type GpuPreference = "auto" | "discrete";
/** Geometric reveal animation shape for theme transitions (Magic UI). */
export type ThemeTransitionShape =
  | "circle"
  | "square"
  | "diamond"
  | "hexagon"
  | "star"
  | "rectangle"
  | "triangle";

/** Where pasted/dropped attachments are saved. */
const ATTACHMENT_FOLDER_DEFAULT = "_attachments";

/** Canonical defaults for every setting. Add new settings here. */
const DEFAULTS = {
  theme: "dark" as string,
  /** Geometric reveal shape when switching themes. */
  themeTransitionShape: "circle" as ThemeTransitionShape,
  /** −1…+1 text-tier scaling; "0" is the designed ladder. */
  themeContrast: "0",
  /** `auto` leaves the choice to Chromium; `discrete` pins the NVIDIA render
   *  node and forces ANGLE's GL backend (Vulkan is rejected on Wayland). */
  gpuPreference: "auto" as GpuPreference,
  /** Folder where pasted/dropped attachments are stored, vault-relative. */
  attachmentFolder: ATTACHMENT_FOLDER_DEFAULT,
  /** Pattern → view type overrides (`*.ext` or exact name). Empty = registry default. */
  fileAssociations: {} as Record<string, string>,
  fileSortOrder: "name-asc" as FileSortOrder,
  autoRevealActiveFile: false as boolean,
  mermaidVaultTrust: false as boolean,
  /** How attachments are organized under the attachment folder. */
  attachmentOrganization: "flat" as
    | "flat"
    | "by_note"
    | "by_type"
    | "by_date"
    | "vault_root"
    | "same_folder"
    | "subfolder",
  /** Template for attachment file naming. */
  attachmentNaming: "{original_name}" as
    | "{original_name}"
    | "{note_name}-{n}"
    | "{date}-{original_name}",
  /** Token template for the attachment folder. Empty = use attachmentOrganization. */
  attachmentPathTemplate: "" as string,
  /** Token template for the attachment file name (no extension). Empty = use attachmentNaming. */
  attachmentNameTemplate: "" as string,
  /** Format for bare `${date}` inside attachment templates. */
  attachmentDateFormat: "YYYYMMDD" as string,
  /** Per-note / per-folder template overrides, keyed by vault-relative path. */
  attachmentOverrides: {} as Record<
    string,
    { pathTemplate?: string; nameTemplate?: string; dateFormat?: string }
  >,
  /** Folder prefixes whose notes always use the global templates. */
  attachmentExcludePaths: [] as string[],
  /** Extensions saved under their original name (lowercase, no dot). */
  attachmentExcludeExtensions: [] as string[],
  /** Auto-rename attachments when the parent note is renamed. */
  renameAttachmentsWithNote: true as boolean,
  /** Relative folder containing template notes (Templates plugin). */
  templateFolder: "Templates" as string,
  /** Folder where new daily notes are created (Daily notes plugin). */
  dailyNotesFolder: "Daily" as string,
  /** Daily note file-name pattern (Moment-style tokens, may contain slashes). */
  dailyNoteDateFormat: "YYYY-MM-DD" as string,
  /** Template file to apply to new daily notes; empty = blank note. */
  dailyNoteTemplate: "" as string,
  /** First day of week in the calendar sidebar: "auto" uses locale, or 0-6 (Sun-Sat). */
  calendarWeekStart: "auto" as string,
  /** Show week numbers in the calendar sidebar. */
  calendarShowWeekNumbers: true as boolean,
  /** Enable weekly notes (Periodic notes). */
  weeklyNotesEnabled: true as boolean,
  /** Folder where new weekly notes are created (Periodic notes). */
  weeklyNotesFolder: "Weekly" as string,
  /** Weekly note file-name pattern (default gggg-[W]ww). */
  weeklyNoteFormat: "gggg-[W]ww" as string,
  /** Template file to apply to new weekly notes. */
  weeklyNoteTemplate: "" as string,
  /** Enable monthly notes (Periodic notes). */
  monthlyNotesEnabled: true as boolean,
  /** Folder where new monthly notes are created (Periodic notes). */
  monthlyNotesFolder: "Monthly" as string,
  /** Monthly note file-name pattern (default YYYY-MM). */
  monthlyNoteFormat: "YYYY-MM" as string,
  /** Template file to apply to new monthly notes. */
  monthlyNoteTemplate: "" as string,
  /** Enable quarterly notes (Periodic notes). */
  quarterlyNotesEnabled: true as boolean,
  /** Folder where new quarterly notes are created (Periodic notes). */
  quarterlyNotesFolder: "Quarterly" as string,
  /** Quarterly note file-name pattern (default YYYY-[Q]Q). */
  quarterlyNoteFormat: "YYYY-[Q]Q" as string,
  /** Template file to apply to new quarterly notes. */
  quarterlyNoteTemplate: "" as string,
  /** Enable yearly notes (Periodic notes). */
  yearlyNotesEnabled: true as boolean,
  /** Folder where new yearly notes are created (Periodic notes). */
  yearlyNotesFolder: "Yearly" as string,
  /** Yearly note file-name pattern (default YYYY). */
  yearlyNoteFormat: "YYYY" as string,
  /** Template file to apply to new yearly notes. */
  yearlyNoteTemplate: "" as string,
  /** Auto-update to the latest stable release (General). */
  autoUpdates: true as boolean,
  /** Auto-update to early access builds (General). */
  earlyAccess: false as boolean,
  /** Display language code (General). */
  language: "en" as string,
  /** Accent color override; empty = follow the active theme (Appearance). */
  accentColor: "" as string,
  /** Interface font family override; empty = token default (Appearance). */
  fontFamily: "" as string,
  /** Note prose font family override; empty = use the interface font. */
  textFontFamily: "" as string,
  /** Monospace font family override; empty = token default (Appearance). */
  monospaceFontFamily: "" as string,
  /** Base interface font size in px (Appearance). */
  fontSize: 14 as number,
  /** Editor prose font size in px (Appearance / Ctrl+Wheel). */
  editorFontSize: 16 as number,
  /** Interface zoom percentage (Appearance). */
  zoomLevel: 100 as number,
  /** Default view mode for new tabs (Editor). */
  defaultViewMode: "live-preview" as "live-preview" | "reading",
  /** Center and limit text line width for reading comfort (Editor). */
  readableLineLength: true as boolean,
  /** CommonMark strict line break rules (Editor). */
  strictLineBreaks: false as boolean,
  /** Show line numbers in the editor gutter (Editor). */
  showLineNumbers: false as boolean,
  /** Allow collapsing sections underneath Markdown headings (Editor). */
  foldHeading: true as boolean,
  /** Allow collapsing indented blocks and lists (Editor). */
  foldIndent: true as boolean,
  /** Auto-close brackets and markdown formatting pairs (Editor). */
  autoPairBrackets: true as boolean,
  /** Show floating formatting toolbar on text selection (Editor). */
  showFloatingToolbar: false as boolean,
  /** Enable native Chromium spellcheck in the editor and note title (Editor). */
  spellcheck: true as boolean,
  /** Active Chromium spellcheck languages on Windows/Linux (empty = OS locale). */
  spellcheckLanguages: [] as string[],
  /** Indentation unit: 2 spaces, 4 spaces, or a tab (Editor). */
  tabSize: "2" as "2" | "4" | "tab",
  /** Vim modal editing keybindings (Editor). */
  vimMode: false as boolean,
  /** Strip trailing whitespace on save; hard line breaks preserved (Editor). */
  lintTrailingWhitespace: false as boolean,
  /** Collapse blank runs to one blank on save (Editor). */
  lintCollapseBlankLines: false as boolean,
  /** Ensure blank lines around headings on save (Editor). */
  lintHeadingSpacing: false as boolean,
  /** Normalize `*`/`+` bullets to `-` on save (Editor). */
  lintListMarkers: false as boolean,
  /** Sort top-level frontmatter keys on save (Editor). */
  lintYamlSort: false as boolean,
  /** Where newly created notes are saved (Files & links). */
  defaultNoteLocation: "vault-root" as
    | "vault-root"
    | "same-folder"
    | "specified-folder",
  /** Format used for new internal links (Files & links). */
  newLinkFormat: "wikilink" as "wikilink" | "markdown",
  /** Update internal links when a note is renamed or moved (Files & links). */
  autoUpdateLinks: true as boolean,
  /** Rich-paste insertion mode: Smart/Keep formatting convert pasted HTML to
   *  Markdown; Plain text declines rich content and pastes raw text only. */
  defaultPasteMode: "smart" as "smart" | "keep-formatting" | "plain-text",
  /** When a pasted URL wraps the current selection into a link (Files & links). */
  pastedUrlMode: "smart" as "smart" | "always" | "never",
  /** Save images referenced by a paste into the vault (Files & links). Off
   *  keeps the remote URLs, which may expire. */
  pasteMediaFetch: "all" as PasteMediaFetchMode,
  /** Label the paste chooser with the source page's vendor (Files & links). */
  pasteShowProvenance: true as boolean,
  /** Global filter applied to all task queries (Tasks). */
  tasksGlobalFilter: "" as string,
  /** Priority applied to new tasks; "none" omits a signifier (Tasks). */
  tasksDefaultPriority: "none" as
    | "none"
    | "highest"
    | "high"
    | "medium"
    | "low"
    | "lowest",
  /** Auto-stamp ⭐ (done date) when a task is completed (Tasks). */
  tasksDoneDateAutoAdd: true as boolean,
  /** Auto-stamp ️✖️ (cancelled date) when a task is cancelled (Tasks). */
  tasksCancelledDateAutoAdd: true as boolean,
  /** Checkbox sequence for status cycling; comma-separated status names
   *  ("in_progress" = [/], "done" = [x]) consumed by task UI. */
  tasksStatusSequence: "in_progress,done" as string,
  /** Where a new task line is inserted relative to the cursor (Tasks). */
  tasksNewTaskPosition: "above" as "above" | "below",
  /** Remove the scheduled signifier when a recurring task is completed. */
  tasksRemoveScheduledOnRecurrence: false as boolean,
  /** Per-core-plugin enabled state (Core plugins manager). Absent = enabled. */
  enabledPlugins: {} as Record<string, boolean>,
};

type SettingsKey = keyof typeof DEFAULTS;
type SettingsValues = typeof DEFAULTS;

/**
 * Which persistence tier owns each setting (ADR-030 §6, ADR-083 §2.1).
 *
 * Mirrors `SettingScope::of_key` in `commands/settings.rs`; the parity test
 * asserts the two agree. `setSetting` checks here before invoking so a
 * vault-scoped key is written to the vault tier even though the store shape
 * is identical in both.
 */
export type SettingScopeName = "app" | "vault";

/** Vault tier per ADR-030 §6 Tier 2; every other key is app-scoped. */
const VAULT_SCOPED_SETTING_KEYS = new Set<string>([
  "attachmentFolder",
  "attachmentOrganization",
  "attachmentNaming",
  "renameAttachmentsWithNote",
  "newLinkFormat",
  "defaultNoteLocation",
  "readableLineLength",
  "strictLineBreaks",
  "showLineNumbers",
  "foldHeading",
  "foldIndent",
  "autoPairBrackets",
  "showFloatingToolbar",
  "vimMode",
  "tabSize",
  "tabWidth",
  "defaultViewMode",
  "defaultViewModeNote",
  "fileSortOrder",
  "autoRevealActiveFile",
  "dailyNotesFolder",
  "dailyNoteDateFormat",
  "dailyNoteTemplate",
  "templateFolder",
  "weeklyNotesEnabled",
  "enabledPlugins",
  "mermaidVaultTrust",
]);

/** Scope of a setting key; keys not in the vault map are app-scoped. */
export function settingScope(key: string): SettingScopeName {
  return VAULT_SCOPED_SETTING_KEYS.has(key) ? "vault" : "app";
}

interface SettingsStore {
  values: Record<string, unknown>;
  set: (key: string, value: unknown) => void;
}

type ChangedListener = (payload: { key: string; value: unknown }) => void;

/** Structural slice of `App.settings` consumed by `bindSettingsClient`. */
export interface SettingsClientLike {
  getAll(): Record<string, unknown>;
  set(key: string, value: unknown): Promise<void>;
  onChanged?: (listener: ChangedListener) => () => void;
  replaceAll?: (values: Record<string, unknown>) => void;
}

export type SettingsEventsLike = {
  on(topic: "settings:changed", listener: ChangedListener): () => void;
};

let boundClient: SettingsClientLike | null = null;
let boundUnsubscribe: (() => void) | null = null;

export const useSettingsStore = create<SettingsStore>()(
  subscribeWithSelector((set) => ({
    values: { ...DEFAULTS },
    set: (key, value) => {
      if (boundClient) {
        void boundClient.set(key, value).catch(() => undefined);
      } else {
        set((state) => ({ values: { ...state.values, [key]: value } }));
      }
    },
  })),
);

/** Project one `settings:changed` payload into the store values. */
function applySettingsChanged(key: string, value: unknown): void {
  const next =
    key === "pasteMediaFetch"
      ? normalizePasteMediaFetch(value)
      : value === undefined && key in DEFAULTS
        ? DEFAULTS[key as SettingsKey]
        : value;
  useSettingsStore.setState((state) => {
    if (next === undefined) {
      const values = { ...state.values };
      delete values[key];
      return { values };
    }
    return { values: { ...state.values, [key]: next } };
  });
}

/** Connect the store to an authoritative client; returns the disposer. */
export function bindSettingsClient(
  client: SettingsClientLike,
  events?: SettingsEventsLike,
): () => void {
  boundUnsubscribe?.();
  boundUnsubscribe = null;
  boundClient = client;
  const merged: Record<string, unknown> = {
    ...DEFAULTS,
    ...useSettingsStore.getState().values,
    ...client.getAll(),
  };
  merged.pasteMediaFetch = normalizePasteMediaFetch(merged.pasteMediaFetch);
  client.replaceAll?.(merged);
  useSettingsStore.setState({ values: merged });
  const handler: ChangedListener = ({ key, value }) =>
    applySettingsChanged(key, value);
  boundUnsubscribe = client.onChanged
    ? client.onChanged(handler)
    : events
      ? events.on("settings:changed", handler)
      : null;
  return () => {
    if (boundClient !== client) return;
    boundClient = null;
    boundUnsubscribe?.();
    boundUnsubscribe = null;
  };
}

/** Select one setting value; the component re-renders when that key changes. */
export function useSetting<K extends SettingsKey>(key: K): SettingsValues[K] {
  return useSettingsStore((state) => state.values[key] as SettingsValues[K]);
}

/** Imperative read of a single setting — for module scope / command callbacks. */
export function getSetting<K extends SettingsKey>(key: K): SettingsValues[K] {
  return useSettingsStore.getState().values[key] as SettingsValues[K];
}

/**
 * Write a setting value. Bound: the client lands the value locally,
 * emits the change, then persists; a rejection emits the rollback
 * (the client logs it). Unbound: local store write plus a direct
 * `set_setting` persist (pre-bind boot/tests).
 */
export function setSetting<K extends SettingsKey>(
  key: K,
  value: SettingsValues[K],
) {
  if (boundClient) {
    void boundClient.set(key, value).catch(() => undefined);
    return;
  }
  useSettingsStore.getState().set(key, value);
  // Rust owns the tier mapping so command callers cannot disagree on scope.
  queries
    .set_setting({ key, value })
    .then(expectSuccess)
    .catch((err) => {
      console.error(`Failed to persist setting "${key}":`, err);
    });
}

/** String-keyed write — delegates to the typed setter with unsafe casts. */
export function writeSetting(key: string, value: unknown) {
  setSetting(key as SettingsKey, value as never);
}

/** Settings whose value is a plain string — the only kind the settings UI edits. */
export type StringSettingKey = {
  [K in SettingsKey]: SettingsValues[K] extends string ? K : never;
}[SettingsKey];

/**
 * Initialize from the Rust boot result: `DEFAULTS ⊕ app ⊕ vault`, with
 * the vault tier winning per key. A bound client receives the merged map.
 */
export function initSettings(
  global: Record<string, unknown> | undefined,
  vault?: Record<string, unknown> | undefined,
) {
  const merged = { ...DEFAULTS, ...global, ...vault };
  merged.pasteMediaFetch = normalizePasteMediaFetch(merged.pasteMediaFetch);
  boundClient?.replaceAll?.(merged);
  useSettingsStore.setState({ values: merged });
  const platform = spellcheck.platform();
  if (platform === "win32" || platform === "linux") {
    const langs = Array.isArray(merged.spellcheckLanguages)
      ? merged.spellcheckLanguages.filter(
          (l): l is string => typeof l === "string",
        )
      : [];
    void spellcheck.setLanguages(langs);
  }
}
/** Merge settings committed by a backend import into the client and store. */
export function mergeSettings(values: Record<string, unknown>) {
  const normalized =
    "pasteMediaFetch" in values
      ? {
          ...values,
          pasteMediaFetch: normalizePasteMediaFetch(values.pasteMediaFetch),
        }
      : values;
  if (boundClient) {
    boundClient.replaceAll?.({ ...boundClient.getAll(), ...normalized });
  }
  useSettingsStore.setState((state) => ({
    values: { ...state.values, ...normalized },
  }));
}

/** Restore removed settings to defaults after backend import rollback. */
export function resetSettings(keys: string[]) {
  const defaults: Record<string, unknown> = {};
  for (const key of keys) {
    if (key in DEFAULTS) {
      defaults[key] = DEFAULTS[key as SettingsKey];
    }
  }
  mergeSettings(defaults);
}

export interface BoundedNumericSettingSpec {
  readonly min: number;
  readonly max: number;
  readonly default: number;
}

export const ZOOM_BOUNDS = {
  min: 50,
  max: 200,
  default: 100,
  sliderStep: 5,
  keyboardStep: 10,
} as const;

export const EDITOR_FONT_SIZE_BOUNDS = {
  min: 10,
  max: 36,
  default: 16,
  step: 1,
} as const;

/** Step and clamp a numeric setting (`zoomLevel` or `editorFontSize`). */
export function stepBoundedSetting(
  key: "zoomLevel" | "editorFontSize",
  delta: number,
  bounds: BoundedNumericSettingSpec,
): number {
  const current = getSetting(key);
  const next = Math.max(
    bounds.min,
    Math.min(bounds.max, Math.round(current + delta)),
  );
  if (next !== current) {
    setSetting(key, next);
  }
  return next;
}

/** Reset a bounded numeric setting to its default if changed. */
export function resetBoundedSetting(
  key: "zoomLevel" | "editorFontSize",
  bounds: BoundedNumericSettingSpec,
): number {
  if (getSetting(key) !== bounds.default) {
    setSetting(key, bounds.default);
  }
  return bounds.default;
}
