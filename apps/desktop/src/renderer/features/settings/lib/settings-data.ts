import {
  signal,
  type ReadonlySignal,
  type Signal,
} from "@workspace/utils/pure";

import {
  applySettingsChange,
  createSettingsValues,
  EDITOR_FONT_SIZE_BOUNDS,
  mergeSettingsValues,
  SETTINGS_DEFAULTS,
  settingScope,
  settingsDefaultsForKeys,
  stepBoundedValue,
  ZOOM_BOUNDS,
  type BoundedNumericSettingSpec,
  type FileSortOrder,
  type GpuPreference,
  type SettingsClientLike,
  type SettingsEventsLike,
  type SettingsKey,
  type SettingsScopeName,
  type SettingsValues,
  type StringSettingKey,
  type ThemeTransitionShape,
  type WritingVoice,
} from "./settingsCore";

export {
  EDITOR_FONT_SIZE_BOUNDS,
  SETTINGS_DEFAULTS,
  ZOOM_BOUNDS,
  settingScope,
};
export type {
  BoundedNumericSettingSpec,
  FileSortOrder,
  GpuPreference,
  SettingsClientLike,
  SettingsEventsLike,
  SettingsKey,
  SettingsScopeName,
  SettingsValues,
  StringSettingKey,
  ThemeTransitionShape,
  WritingVoice,
};

type ChangedListener = (payload: { key: string; value: unknown }) => void;

/**
 * Host-owned settings projection/controller over the canonical
 * `SettingsClient`. One instance is created per host presentation; it owns
 * its signal, subscription, and bound-client reference without module state.
 */
export interface SettingsDataStore {
  /** Reactive settings values (defaults merged under owner values). */
  readonly values: ReadonlySignal<Record<string, unknown>>;
  getSnapshot(): Record<string, unknown>;
  getAll(): Record<string, unknown>;
  get<K extends SettingsKey>(key: K): SettingsValues[K];
  getRaw(key: string): unknown;
  set<K extends SettingsKey>(key: K, value: SettingsValues[K]): void;
  write(key: string, value: unknown): void;
  merge(values: Record<string, unknown>): void;
  reset(keys: readonly string[]): void;
  stepBounded(
    key: "zoomLevel" | "editorFontSize",
    delta: number,
    bounds: BoundedNumericSettingSpec,
  ): number;
  resetBounded(
    key: "zoomLevel" | "editorFontSize",
    bounds: BoundedNumericSettingSpec,
  ): number;
  getSignal<T = unknown>(key: string): ReadonlySignal<T> | undefined;
  subscribe(
    listener: (
      values: Readonly<Record<string, unknown>>,
      previous: Readonly<Record<string, unknown>>,
    ) => void,
  ): () => void;
  replaceValues(values: Record<string, unknown>): void;
  applyChanged(key: string, value: unknown): void;
  bind(client: SettingsClientLike, events?: SettingsEventsLike): () => void;
  /** Unbind the client and drop vault-scoped values for a vault switch. */
  resetForVaultSwitch(): void;
  dispose(): void;
}

export function createSettingsDataStore(
  initialValues: Record<string, unknown> = {},
): SettingsDataStore {
  const values: Signal<Record<string, unknown>> = signal(
    createSettingsValues(initialValues),
  );
  let boundClient: SettingsClientLike | null = null;
  let boundUnsubscribe: (() => void) | null = null;
  let disposed = false;

  const detachClient = (): void => {
    boundClient = null;
    boundUnsubscribe?.();
    boundUnsubscribe = null;
  };

  const getSnapshot = (): Record<string, unknown> => values.peek();

  const replaceValues = (next: Record<string, unknown>): void => {
    values.set(next);
  };

  const applyChanged = (key: string, value: unknown): void => {
    values.update((current) => applySettingsChange(current, key, value));
  };

  const store: SettingsDataStore = {
    values,
    getSnapshot,
    getAll: getSnapshot,
    get<K extends SettingsKey>(key: K): SettingsValues[K] {
      return getSnapshot()[key] as SettingsValues[K];
    },
    getRaw(key: string): unknown {
      return getSnapshot()[key];
    },
    set<K extends SettingsKey>(key: K, value: SettingsValues[K]): void {
      if (boundClient) {
        void boundClient.set(key, value).catch(() => undefined);
      } else {
        store.applyChanged(key, value);
      }
    },
    write(key: string, value: unknown): void {
      store.set(key as SettingsKey, value as never);
    },
    merge(input: Record<string, unknown>): void {
      const normalized = mergeSettingsValues({}, input);
      if (boundClient) {
        boundClient.applyAll(normalized);
      } else {
        values.update((current) =>
          mergeSettingsValues(current, normalized),
        );
      }
    },
    reset(keys: readonly string[]): void {
      store.merge(settingsDefaultsForKeys(keys));
    },
    stepBounded(key, delta, bounds): number {
      const current = store.get(key);
      const next = stepBoundedValue(current, delta, bounds);
      if (next !== current) store.set(key, next);
      return next;
    },
    resetBounded(key, bounds): number {
      if (store.get(key) !== bounds.default) {
        store.set(key, bounds.default);
      }
      return bounds.default;
    },
    getSignal<T = unknown>(key: string): ReadonlySignal<T> | undefined {
      return boundClient?.signal?.<T>(key);
    },
    subscribe(listener): () => void {
      return values.subscribe((next, previous) => {
        if (previous === undefined) return;
        listener(next, previous);
      });
    },
    replaceValues,
    applyChanged,
    bind(client: SettingsClientLike, events?: SettingsEventsLike): () => void {
      detachClient();
      boundClient = client;
      const completed = createSettingsValues(client.getAll());
      client.applyAll(completed);
      replaceValues(client.getAll());
      const handler: ChangedListener = ({ key, value }) => {
        if (boundClient !== client) return;
        applyChanged(key, value);
      };
      boundUnsubscribe = client.onChanged
        ? client.onChanged(handler)
        : events
          ? events.on("settings:changed", handler)
          : null;
      return () => {
        if (boundClient !== client) return;
        detachClient();
      };
    },
    resetForVaultSwitch(): void {
      if (disposed) return;
      detachClient();
      const appValues: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(getSnapshot())) {
        if (settingScope(key) !== "vault") appValues[key] = value;
      }
      replaceValues(createSettingsValues(appValues));
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      detachClient();
    },
  };
  return store;
}
