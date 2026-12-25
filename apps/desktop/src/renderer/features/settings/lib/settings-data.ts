import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import type { ReadonlySignal } from "@workspace/utils/pure";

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

/**
 * Allowlisted read-hook bridge projecting the host-owned `SettingsClient`
 * (ADR-0149 / ADR-0151) for temporary legacy React consumers until Stage 4.
 * Once bound, the host client is the only writer; no pre-bind IPC fallback
 * exists.
 */

interface SettingsStore {
  values: Record<string, unknown>;
  set: (key: string, value: unknown) => void;
}

type ChangedListener = (payload: { key: string; value: unknown }) => void;

let boundClient: SettingsClientLike | null = null;
let boundUnsubscribe: (() => void) | null = null;

export const useSettingsStore = create<SettingsStore>()(
  subscribeWithSelector((set) => ({
    values: { ...SETTINGS_DEFAULTS },
    set: (key, value) => {
      if (boundClient) {
        void boundClient.set(key, value).catch(() => undefined);
      } else {
        set((state) => ({ values: { ...state.values, [key]: value } }));
      }
    },
  })),
);

function applySettingsChanged(key: string, value: unknown): void {
  useSettingsStore.setState((state) => ({
    values: applySettingsChange(state.values, key, value),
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
  const completed = createSettingsValues(client.getAll());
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
 * Host-owned reactive signal for one setting key. Returns undefined for
 * isolated unbound tests or minimal settings-client doubles without `signal`.
 */
export function getSettingSignal<T = unknown>(
  key: string,
): ReadonlySignal<T> | undefined {
  return boundClient?.signal?.<T>(key);
}

/**
 * Write a setting value through the bound host `SettingsClient` (optimistic
 * emit + signal update, rollback on rejection). When unbound (isolated unit
 * tests), updates only the local projection with zero IPC fallback.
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
}

/** String-keyed write — delegates to the typed setter with unsafe casts. */
export function writeSetting(key: string, value: unknown) {
  setSetting(key as SettingsKey, value as never);
}

/**
 * Merge settings committed by a backend import: bound, to the owner only
 * (no persist — already committed); unbound, into the pre-bind projection.
 */
export function mergeSettings(values: Record<string, unknown>) {
  const normalized = mergeSettingsValues({}, values);
  if (boundClient) {
    boundClient.applyAll(normalized);
  } else {
    useSettingsStore.setState((state) => ({
      values: mergeSettingsValues(state.values, normalized),
    }));
  }
}

/** Restore removed settings to defaults after backend import rollback. */
export function resetSettings(keys: string[]) {
  mergeSettings(settingsDefaultsForKeys(keys));
}

/** Step and clamp a numeric setting (`zoomLevel` or `editorFontSize`). */
export function stepBoundedSetting(
  key: "zoomLevel" | "editorFontSize",
  delta: number,
  bounds: BoundedNumericSettingSpec,
): number {
  const current = getSetting(key);
  const next = stepBoundedValue(current, delta, bounds);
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
