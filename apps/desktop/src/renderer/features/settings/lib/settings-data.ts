import {
  normalizePasteMediaFetch,
  type PasteMediaFetchMode,
  getViewEndpoints,
} from "@workspace/views";
import { expectSuccess } from "@workspace/platform";
import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";

import {
  SETTINGS_DEFAULTS as GENERATED_DEFAULTS,
  SETTINGS_SCHEMA,
  type SettingsKey,
  type SettingsScopeName,
} from "../../../../../../../packages/platform/src/generated/settings-schema.generated";

/**
 * Pure React projection of the settings owned by `SettingsClient`
 * (ADR-0140 decision 46): once bound, the client is the only writer and
 * the store follows `settings:changed`; pre-bind values stay out of the
 * owner.
 */

import type { FileSortOrder } from "../../vault/types";

export type { FileSortOrder, SettingsKey, SettingsScopeName };
/** Curated prose typography preset (Modern sans, Editorial serif, Drafting mono). */
export type WritingVoice = "modern" | "editorial" | "drafting";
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

/** Generated defaults with the existing value-domain types for narrowed keys. */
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
type SettingsValues = Omit<BaseSettingsValues, keyof SettingsValueTypes> &
  SettingsValueTypes;

/** Generated canonical defaults; the Rust schema is the single source. */
const DEFAULTS: SettingsValues =
  GENERATED_DEFAULTS as unknown as SettingsValues;

/** Canonical defaults snapshot for the boot seeder: bootstrapSession spreads
 *  it under the persisted boot payload so absent keys reset to defaults on
 *  every boot/vault switch instead of leaking the previous vault's values. */
export const SETTINGS_DEFAULTS: Readonly<Record<string, unknown>> = DEFAULTS;

/**
 * Explicit persistence tier from the generated Rust settings schema.
 * Unknown keys have no wildcard fallback and return `undefined`.
 */
export function settingScope(key: string): SettingsScopeName | undefined {
  if (!Object.prototype.hasOwnProperty.call(SETTINGS_SCHEMA, key)) {
    return undefined;
  }
  return SETTINGS_SCHEMA[key as SettingsKey].scope;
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
  applyAll(values: Record<string, unknown>): void;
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
  // An `undefined` payload is the owner's rollback for an unset key
  // (SettingsClient deletes the key, then emits `undefined`): the store
  // deletes too rather than projecting DEFAULTS back in — that projection
  // left the store holding a value the owner did not have.
  if (value === undefined) {
    useSettingsStore.setState((state) => {
      const values = { ...state.values };
      delete values[key];
      return { values };
    });
    return;
  }
  const next =
    key === "pasteMediaFetch" ? normalizePasteMediaFetch(value) : value;
  useSettingsStore.setState((state) => ({
    values: { ...state.values, [key]: next },
  }));
}

/**
 * Connect the projection to the owning client; returns the disposer.
 * One-time owner completion (`DEFAULTS` under client values, applied in
 * the client), then the projection snapshots the owner. Pre-bind store
 * values stay out of the owner; the store is projection-only.
 */
export function bindSettingsClient(
  client: SettingsClientLike,
  events?: SettingsEventsLike,
): () => void {
  boundUnsubscribe?.();
  boundUnsubscribe = null;
  boundClient = client;
  const completed: Record<string, unknown> = {
    ...DEFAULTS,
    ...client.getAll(),
  };
  completed.pasteMediaFetch = normalizePasteMediaFetch(
    completed.pasteMediaFetch,
  );
  client.applyAll(completed);
  useSettingsStore.setState({ values: client.getAll() });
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
 * Write a setting value. Bound: through the client (optimistic emit,
 * rollback on rejection). Unbound: store write plus direct persist
 * (pre-bind boot/tests).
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
  getViewEndpoints()
    .queries.set_setting({ key, value })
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
 * Merge settings committed by a backend import: bound, to the owner only
 * (no persist — already committed); unbound, into the pre-bind projection.
 */
export function mergeSettings(values: Record<string, unknown>) {
  const normalized =
    "pasteMediaFetch" in values
      ? {
          ...values,
          pasteMediaFetch: normalizePasteMediaFetch(values.pasteMediaFetch),
        }
      : values;
  if (boundClient) {
    boundClient.applyAll(normalized);
  } else {
    useSettingsStore.setState((state) => ({
      values: { ...state.values, ...normalized },
    }));
  }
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
