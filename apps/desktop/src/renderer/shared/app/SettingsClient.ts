import {
  SETTINGS_SCHEMA,
  type SettingsKey,
} from "../../../../../../packages/platform/src/generated/settings-schema.generated";
import {
  signal,
  type ReadonlySignal,
  type Signal,
} from "@workspace/utils/pure";
import type { EventBus } from "./EventBus";
import type { DirectTransport } from "@workspace/platform";
import type { SettingsChangedPayload } from "./types";

/**
 * Single owner of frontend settings values, seeded once from the boot
 * payload at construction (ADR-0140 decision 46 / ADR-0149). `set()` lands
 * the value locally, updates its per-key signal, and emits `settings:changed`
 * before the `set_setting` round trip; a rejected round trip restores the
 * prior value, updates the signal, emits the rollback, and rethrows. Bulk
 * updates from already-persisted sources (boot, settings import) go through
 * `applyAll`, which emits per changed key — there is no silent write path.
 */
export class SettingsClient {
  private values: Record<string, unknown>;
  private appLayer: Record<string, unknown>;
  private vaultKeys = new Set<string>();
  private readonly defaultValues: Record<string, unknown>;
  private readonly keySignals = new Map<string, Signal<unknown>>();

  constructor(
    private readonly transport: DirectTransport,
    private readonly events: EventBus,
    initialValues: Record<string, unknown> = {},
    defaults: Record<string, unknown> = {},
  ) {
    this.defaultValues = { ...defaults };
    this.appLayer = { ...initialValues };
    this.values = { ...defaults, ...initialValues };
  }

  get<T = unknown>(key: string): T | undefined {
    return this.values[key] as T | undefined;
  }

  has(key: string): boolean {
    return key in this.values;
  }

  getAll(): Record<string, unknown> {
    return { ...this.values };
  }

  /** Per-key reactive signal backed by the host settings owner. */
  signal<T = unknown>(key: string): ReadonlySignal<T> {
    let entry = this.keySignals.get(key);
    if (!entry) {
      entry = signal<unknown>(this.values[key]);
      this.keySignals.set(key, entry);
    }
    return entry as ReadonlySignal<T>;
  }

  /** Subscribe to `settings:changed`; returns the unsubscribe function. */
  onChanged(listener: (payload: SettingsChangedPayload) => void): () => void {
    return this.events.on("settings:changed", listener);
  }

  private isVaultScoped(key: string): boolean {
    if (Object.prototype.hasOwnProperty.call(SETTINGS_SCHEMA, key)) {
      return SETTINGS_SCHEMA[key as SettingsKey].scope === "vault";
    }
    return this.vaultKeys.has(key);
  }

  /**
   * Merge externally produced values into the owner map (boot/import;
   * already persisted by the caller, so no round trip). Emits
   * `settings:changed` and updates per-key signals for every key whose value
   * actually changes — no silent path remains.
   */
  applyAll(values: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(values)) {
      if (Object.is(this.values[key], value)) continue;
      this.values[key] = value;
      if (this.isVaultScoped(key)) {
        this.vaultKeys.add(key);
      } else {
        this.appLayer[key] = value;
      }
      this.notifyKey(key, value);
    }
  }

  /**
   * Replace the active vault overlay while preserving the app-tier layer
   * (ADR-0149/0152). Stale keys from the previous vault revert to the app
   * layer (or default, or `undefined`), update signals, and emit
   * `settings:changed`.
   */
  replaceVaultOverlay(
    appValues: Record<string, unknown> | undefined,
    vaultValues: Record<string, unknown> | undefined,
  ): void {
    if (appValues !== undefined) {
      this.appLayer = { ...appValues };
    }
    const nextVault = vaultValues ?? {};
    const nextValues: Record<string, unknown> = {
      ...this.defaultValues,
      ...this.appLayer,
      ...nextVault,
    };
    const affected = new Set<string>([
      ...Object.keys(this.values),
      ...Object.keys(nextValues),
      ...this.vaultKeys,
    ]);
    this.vaultKeys = new Set(Object.keys(nextVault));
    for (const key of affected) {
      const hasNext = key in nextValues;
      const nextValue = hasNext ? nextValues[key] : undefined;
      const prevValue = this.values[key];
      const hadPrev = key in this.values;
      if (hasNext === hadPrev && Object.is(prevValue, nextValue)) continue;
      if (hasNext) {
        this.values[key] = nextValue;
      } else {
        delete this.values[key];
      }
      this.notifyKey(key, nextValue);
    }
  }

  /** Clear the active vault overlay, reverting to the app layer. */
  clearVaultOverlay(): void {
    this.replaceVaultOverlay(undefined, {});
  }

  async set(key: string, value: unknown): Promise<void> {
    const hadKey = key in this.values;
    const previous = this.values[key];
    const isVaultKey = this.isVaultScoped(key);
    const hadVaultKey = this.vaultKeys.has(key);
    const hadAppKey = key in this.appLayer;
    const previousApp = this.appLayer[key];
    this.values[key] = value;
    if (isVaultKey) {
      this.vaultKeys.add(key);
    } else {
      this.appLayer[key] = value;
    }
    this.notifyKey(key, value);
    try {
      const outcome = await this.transport.send("set_setting", { key, value });
      if (!outcome.ok) {
        throw new Error(
          `set_setting failed (${outcome.error.code}): ${outcome.error.message}`,
        );
      }
    } catch (err) {
      console.error(
        `[SettingsClient] failed to persist setting "${key}":`,
        err,
      );
      if (Object.is(this.values[key], value)) {
        if (hadKey) {
          this.values[key] = previous;
        } else {
          delete this.values[key];
        }
        if (isVaultKey) {
          if (!hadVaultKey) {
            this.vaultKeys.delete(key);
          }
        } else if (hadAppKey) {
          this.appLayer[key] = previousApp;
        } else {
          delete this.appLayer[key];
        }
        this.notifyKey(key, hadKey ? previous : undefined);
      }
      throw err;
    }
  }

  dispose(): void {
    this.keySignals.clear();
  }

  private notifyKey(key: string, value: unknown): void {
    this.keySignals.get(key)?.set(value);
    this.events.emit("settings:changed", { key, value });
  }
}
