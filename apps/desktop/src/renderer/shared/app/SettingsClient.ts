import type { EventBus } from "./EventBus";
import type { DirectTransport } from "@workspace/platform";
import type { SettingsChangedPayload } from "./types";

/**
 * Single owner of frontend settings values, seeded once from the boot
 * payload at construction (ADR-0140 decision 46). `set()` lands the value
 * locally and emits `settings:changed` before the `set_setting` round
 * trip; a rejected round trip restores the prior value, emits the
 * rollback, and rethrows. Bulk updates from already-persisted sources
 * (boot, settings import) go through `applyAll`, which emits per changed
 * key — there is no silent write path, so projections cannot diverge.
 */
export class SettingsClient {
  private values: Record<string, unknown>;

  constructor(
    private readonly transport: DirectTransport,
    private readonly events: EventBus,
    initialValues: Record<string, unknown> = {},
    defaults: Record<string, unknown> = {},
  ) {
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

  /** Subscribe to `settings:changed`; returns the unsubscribe function. */
  onChanged(listener: (payload: SettingsChangedPayload) => void): () => void {
    return this.events.on("settings:changed", listener);
  }

  /**
   * Merge externally produced values into the owner map (boot/import;
   * already persisted by the caller, so no round trip). Emits
   * `settings:changed` for every key whose value actually changes, so a
   * bound projection follows the owner; no silent path remains.
   */
  applyAll(values: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(values)) {
      if (Object.is(this.values[key], value)) continue;
      this.values[key] = value;
      this.events.emit("settings:changed", { key, value });
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    const hadKey = key in this.values;
    const previous = this.values[key];
    this.values[key] = value;
    this.events.emit("settings:changed", { key, value });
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
      if (this.values[key] === value) {
        if (hadKey) {
          this.values[key] = previous;
        } else {
          delete this.values[key];
        }
        this.events.emit("settings:changed", {
          key,
          value: hadKey ? previous : undefined,
        });
      }
      throw err;
    }
  }

  /**
   * Current merged values. Seeded at construction and kept current by
   * `set()`; the generated contract carries no standalone settings query.
   */
  async refresh(): Promise<Record<string, unknown>> {
    return this.getAll();
  }
}
