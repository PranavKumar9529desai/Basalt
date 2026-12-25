import type { ReadonlySignal } from "@workspace/utils/pure";
import {
  normalizePasteMediaFetch,
  type PasteMediaFetchMode,
} from "@workspace/views";
import {
  SETTINGS_DEFAULTS as GENERATED_DEFAULTS,
  SETTINGS_SCHEMA,
  type SettingsKey,
  type SettingsScopeName,
} from "../../../../../../../packages/platform/src/generated/settings-schema.generated";
import type { FileSortOrder } from "../../vault/types";

export type { FileSortOrder, SettingsKey, SettingsScopeName };

export type WritingVoice = "modern" | "editorial" | "drafting";
export type GpuPreference = "auto" | "discrete";
export type ThemeTransitionShape =
  | "circle"
  | "square"
  | "diamond"
  | "hexagon"
  | "star"
  | "rectangle"
  | "triangle";

type SettingsValueTypes = {
  themeTransitionShape: ThemeTransitionShape;
  writingVoice: WritingVoice;
  gpuPreference: GpuPreference;
  fileAssociations: Record<string, string>;
  fileSortOrder: FileSortOrder;
  attachmentOrganization:
    | "flat"
    | "by_note"
    | "by_type"
    | "by_date"
    | "vault_root"
    | "same_folder"
    | "subfolder";
  attachmentNaming:
    | "{original_name}"
    | "{note_name}-{n}"
    | "{date}-{original_name}";
  attachmentOverrides: Record<
    string,
    { pathTemplate?: string; nameTemplate?: string; dateFormat?: string }
  >;
  attachmentExcludePaths: string[];
  attachmentExcludeExtensions: string[];
  defaultViewMode: "live-preview" | "reading";
  spellcheckLanguages: string[];
  tabSize: "2" | "4" | "tab";
  defaultNoteLocation: "vault-root" | "same-folder" | "specified-folder";
  newLinkFormat: "wikilink" | "markdown";
  defaultPasteMode: "smart" | "keep-formatting" | "plain-text";
  pastedUrlMode: "smart" | "always" | "never";
  pasteMediaFetch: PasteMediaFetchMode;
  tasksDefaultPriority:
    | "none"
    | "highest"
    | "high"
    | "medium"
    | "low"
    | "lowest";
  tasksNewTaskPosition: "above" | "below";
  enabledPlugins: Record<string, boolean>;
};

type WidenDefault<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T;
type BaseSettingsValues = {
  -readonly [K in SettingsKey]: WidenDefault<
    (typeof SETTINGS_SCHEMA)[K]["default"]
  >;
};
export type SettingsValues = Omit<BaseSettingsValues, keyof SettingsValueTypes> &
  SettingsValueTypes;

const DEFAULTS: SettingsValues =
  GENERATED_DEFAULTS as unknown as SettingsValues;

export const SETTINGS_DEFAULTS: Readonly<Record<string, unknown>> = DEFAULTS;

export function settingScope(key: string): SettingsScopeName | undefined {
  if (!Object.prototype.hasOwnProperty.call(SETTINGS_SCHEMA, key)) {
    return undefined;
  }
  return SETTINGS_SCHEMA[key as SettingsKey].scope;
}

type ChangedListener = (payload: { key: string; value: unknown }) => void;

export interface SettingsClientLike {
  getAll(): Record<string, unknown>;
  set(key: string, value: unknown): Promise<void>;
  onChanged?: (listener: ChangedListener) => () => void;
  /** Host-owned per-key signal (ADR-0149 / ADR-0151). */
  signal?<T = unknown>(key: string): ReadonlySignal<T>;
  applyAll(values: Record<string, unknown>): void;
}

export type SettingsEventsLike = {
  on(topic: "settings:changed", listener: ChangedListener): () => void;
};

export type StringSettingKey = {
  [K in SettingsKey]: SettingsValues[K] extends string ? K : never;
}[SettingsKey];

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

export function normalizeSettingValue(key: string, value: unknown): unknown {
  if (value === undefined) return undefined;
  return key === "pasteMediaFetch" ? normalizePasteMediaFetch(value) : value;
}

export function createSettingsValues(
  initial?: Record<string, unknown>,
): Record<string, unknown> {
  const values: Record<string, unknown> = { ...DEFAULTS, ...initial };
  values.pasteMediaFetch = normalizePasteMediaFetch(values.pasteMediaFetch);
  return values;
}

export function applySettingsChange(
  values: Record<string, unknown>,
  key: string,
  value: unknown,
): Record<string, unknown> {
  if (value === undefined) {
    const next = { ...values };
    delete next[key];
    return next;
  }
  return { ...values, [key]: normalizeSettingValue(key, value) };
}

export function mergeSettingsValues(
  values: Record<string, unknown>,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  const normalized =
    "pasteMediaFetch" in incoming
      ? {
          ...incoming,
          pasteMediaFetch: normalizePasteMediaFetch(incoming.pasteMediaFetch),
        }
      : incoming;
  return { ...values, ...normalized };
}

export function settingsDefaultsForKeys(
  keys: readonly string[],
): Record<string, unknown> {
  const defaults: Record<string, unknown> = {};
  for (const key of keys) {
    if (key in DEFAULTS) {
      defaults[key] = DEFAULTS[key as SettingsKey];
    }
  }
  return defaults;
}

export function resetSettingsValues(
  values: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  return mergeSettingsValues(values, settingsDefaultsForKeys(keys));
}

export function stepBoundedValue(
  current: number,
  delta: number,
  bounds: BoundedNumericSettingSpec,
): number {
  return Math.max(bounds.min, Math.min(bounds.max, Math.round(current + delta)));
}

export function resetBoundedValue(
  current: number,
  bounds: BoundedNumericSettingSpec,
): number {
  return current === bounds.default ? current : bounds.default;
}

export type SettingsPersist = (
  key: string,
  value: unknown,
) => Promise<void> | void;

export interface SettingsControllerOptions {
  initialValues?: Record<string, unknown>;
  persist?: SettingsPersist;
}

type ValuesListener = (values: Readonly<Record<string, unknown>>) => void;

export class SettingsController {
  private values: Record<string, unknown>;
  private readonly listeners = new Set<ValuesListener>();
  private readonly persist: SettingsPersist | undefined;
  private disposed = false;

  constructor(options: SettingsControllerOptions = {}) {
    this.values = createSettingsValues(options.initialValues);
    this.persist = options.persist;
  }

  getSnapshot(): Readonly<Record<string, unknown>> {
    return this.values;
  }

  getSetting<K extends SettingsKey>(key: K): SettingsValues[K];
  getSetting(key: string): unknown;
  getSetting(key: string): unknown {
    return this.values[key];
  }

  setSetting<K extends SettingsKey>(key: K, value: SettingsValues[K]): void;
  setSetting(key: string, value: unknown): void;
  setSetting(key: string, value: unknown): void {
    if (this.disposed) return;
    const next = normalizeSettingValue(key, value);
    this.values = { ...this.values, [key]: next };
    this.notify();
    this.persistValue(key, next);
  }

  applySettingsChanged(key: string, value: unknown): void {
    if (this.disposed) return;
    this.values = applySettingsChange(this.values, key, value);
    this.notify();
  }

  mergeSettings(incoming: Record<string, unknown>): void {
    if (this.disposed) return;
    this.values = mergeSettingsValues(this.values, incoming);
    this.notify();
  }

  resetSettings(keys: readonly string[]): void {
    if (this.disposed) return;
    this.values = resetSettingsValues(this.values, keys);
    this.notify();
  }

  stepBoundedSetting(
    key: "zoomLevel" | "editorFontSize",
    delta: number,
    bounds: BoundedNumericSettingSpec,
  ): number {
    if (this.disposed) return bounds.default;
    const current = this.getSetting(key);
    const next = stepBoundedValue(current, delta, bounds);
    if (next !== current) this.setSetting(key, next);
    return next;
  }

  resetBoundedSetting(
    key: "zoomLevel" | "editorFontSize",
    bounds: BoundedNumericSettingSpec,
  ): number {
    if (this.disposed) return bounds.default;
    const current = this.getSetting(key);
    const next = resetBoundedValue(current, bounds);
    if (next !== current) this.setSetting(key, next);
    return next;
  }

  subscribe(listener: ValuesListener): () => void {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  reset(): void {
    if (this.disposed) return;
    this.values = createSettingsValues();
    this.notify();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.values = createSettingsValues();
    this.listeners.clear();
  }

  private notify(): void {
    if (this.disposed) return;
    for (const listener of this.listeners) listener(this.values);
  }

  private persistValue(key: string, value: unknown): void {
    const persist = this.persist;
    if (!persist) return;
    try {
      void Promise.resolve(persist(key, value)).catch(() => undefined);
    } catch {
      return;
    }
  }
}

export function createSettingsController(
  options?: SettingsControllerOptions,
): SettingsController {
  return new SettingsController(options);
}
