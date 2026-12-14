import type { EventBus } from "./EventBus";
import type { CoreTransport } from "./transport";
import type { SettingsChangedPayload } from "./types";

/**
 * Owner of merged frontend settings, seeded from the boot payload at
 * construction. `set()` lands the value locally and emits
 * `settings:changed` before the `set_setting` round trip; a rejected
 * round trip restores the prior value, emits the rollback, and rethrows.
 */
export class SettingsClient {
  private values: Record<string, unknown>;

  constructor(
    private readonly transport: CoreTransport,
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

  /** Replace local values in place (boot/import seed; no persist, no emit). */
  replaceAll(values: Record<string, unknown>): void {
    this.values = { ...values };
  }

  async set(key: string, value: unknown): Promise<void> {
    const hadKey = key in this.values;
    const previous = this.values[key];
    this.values[key] = value;
    this.events.emit("settings:changed", { key, value });
    try {
      await this.transport.query("set_setting", { key, value });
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
