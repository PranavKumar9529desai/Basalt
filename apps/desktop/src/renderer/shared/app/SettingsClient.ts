import type { EventBus } from "./EventBus";
import type { CoreTransport } from "./transport";

interface BootSettingsPayload {
  settings?: Record<string, unknown>;
  vault_settings?: Record<string, unknown>;
}

/**
 * Settings access over the transport. Values are seeded from the boot
 * result at construction (the settings endpoint surface is write-only plus
 * the boot payload); `refresh()` re-pulls that payload explicitly. Writes
 * persist through `set_setting` first, then land locally and emit
 * `settings:changed` on `app.events`.
 */
export class SettingsClient {
  private values: Record<string, unknown>;

  constructor(
    private readonly transport: CoreTransport,
    private readonly events: EventBus,
    initialValues: Record<string, unknown> = {},
  ) {
    this.values = { ...initialValues };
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

  async set(key: string, value: unknown): Promise<void> {
    await this.transport.query("set_setting", { key, value });
    this.values[key] = value;
    this.events.emit("settings:changed", { key, value });
  }

  async refresh(): Promise<Record<string, unknown>> {
    const boot = await this.transport.query<BootSettingsPayload>("boot");
    this.values = { ...boot.settings, ...boot.vault_settings };
    return this.getAll();
  }
}
