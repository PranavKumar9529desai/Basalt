import type { HostUpdateController } from "@workspace/app-api";
import {
  expectSuccess,
  listen as platformListen,
  type AppUpdateSnapshot,
  type EndpointTables,
} from "@workspace/platform";
import {
  DisposableStore,
  signal,
  type ReadonlySignal,
  type Signal,
} from "@workspace/utils/pure";
import type { IngressListen } from "../shared/app/eventIngress";
import type { SettingsClient } from "../shared/app/SettingsClient";

const UPDATE_STATE_TOPIC = "app://update-state";
const AUTO_CHECK_SETTING = "autoCheckUpdates";

export interface UpdateControllerOptions {
  readonly endpoints: Pick<EndpointTables, "hostCommands">;
  readonly settings: Pick<SettingsClient, "get" | "set" | "onChanged">;
  readonly listen?: IngressListen;
}

function isAppUpdateSnapshot(value: unknown): value is AppUpdateSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { status?: unknown; currentVersion?: unknown };
  return (
    typeof candidate.status === "string" &&
    typeof candidate.currentVersion === "string"
  );
}

function createInitialSnapshot(autoCheckUpdates: boolean): AppUpdateSnapshot {
  return Object.freeze({
    status: "idle",
    currentVersion: "",
    availableVersion: null,
    releaseDate: null,
    releaseNotes: null,
    releaseUrl: null,
    progress: null,
    error: null,
    autoCheckUpdates,
    canAutoInstall: false,
    supported: false,
  });
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim()
    ? error.message
    : fallback;
}

export class UpdateController implements HostUpdateController {
  readonly state: ReadonlySignal<AppUpdateSnapshot>;
  private readonly snapshotSignal: Signal<AppUpdateSnapshot>;
  private readonly store = new DisposableStore();
  private readonly endpoints: Pick<EndpointTables, "hostCommands">;
  private readonly settings: Pick<SettingsClient, "get" | "set" | "onChanged">;
  private started = false;
  private disposed = false;
  private writingAutoCheck = false;

  constructor(options: UpdateControllerOptions) {
    this.endpoints = options.endpoints;
    this.settings = options.settings;
    const listen = options.listen ?? platformListen;
    this.snapshotSignal = signal<AppUpdateSnapshot>(
      createInitialSnapshot(this.readAutoCheck()),
    );
    this.state = this.snapshotSignal;
    this.store.add(
      listen<AppUpdateSnapshot>(UPDATE_STATE_TOPIC, (snapshot) => {
        this.applySnapshot(snapshot);
      }),
    );
    this.store.add(
      options.settings.onChanged(({ key }) => {
        if (key !== AUTO_CHECK_SETTING || this.writingAutoCheck) return;
        void this.pushAutoCheck(this.readAutoCheck());
      }),
    );
  }

  getState(): AppUpdateSnapshot {
    return this.snapshotSignal.peek();
  }

  async start(): Promise<void> {
    if (this.started || this.disposed) return;
    this.started = true;
    await this.hydrate();
    if (this.disposed) return;
    await this.pushAutoCheck(this.readAutoCheck());
  }

  async checkNow(): Promise<AppUpdateSnapshot> {
    if (this.disposed) return this.getState();
    try {
      const snapshot = expectSuccess(
        await this.endpoints.hostCommands.host_update_check(),
      );
      if (isAppUpdateSnapshot(snapshot)) {
        this.applySnapshot(snapshot);
        return snapshot;
      }
      return this.getState();
    } catch (error) {
      return this.fail(
        errorMessage(error, "Could not check for updates."),
        this.getState(),
      );
    }
  }

  async download(): Promise<AppUpdateSnapshot> {
    if (this.disposed) return this.getState();
    try {
      const snapshot = expectSuccess(
        await this.endpoints.hostCommands.host_update_download(),
      );
      if (isAppUpdateSnapshot(snapshot)) {
        this.applySnapshot(snapshot);
        return snapshot;
      }
      return this.getState();
    } catch (error) {
      return this.fail(
        errorMessage(error, "Could not download the update."),
        this.getState(),
      );
    }
  }

  async installOrOpenRelease(): Promise<AppUpdateSnapshot> {
    if (this.disposed) return this.getState();
    try {
      const snapshot = expectSuccess(
        await this.endpoints.hostCommands.host_update_install(),
      );
      if (isAppUpdateSnapshot(snapshot)) {
        this.applySnapshot(snapshot);
        return snapshot;
      }
      return this.getState();
    } catch (error) {
      return this.fail(
        errorMessage(error, "Could not install the update."),
        this.getState(),
      );
    }
  }

  async setAutoCheckUpdates(enabled: boolean): Promise<void> {
    const next = Boolean(enabled);
    if (this.readAutoCheck() === next) {
      await this.pushAutoCheck(next);
      return;
    }
    this.writingAutoCheck = true;
    try {
      await this.settings.set(AUTO_CHECK_SETTING, next);
    } catch (error) {
      console.warn("[UpdateController] Failed to save update preference:", error);
      return;
    } finally {
      this.writingAutoCheck = false;
    }
    await this.pushAutoCheck(next);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.store.dispose();
  }

  private readAutoCheck(): boolean {
    const raw = this.settings.get<boolean>(AUTO_CHECK_SETTING);
    return raw === undefined ? true : Boolean(raw);
  }

  private async hydrate(): Promise<void> {
    try {
      const snapshot = expectSuccess(
        await this.endpoints.hostCommands.host_update_get_state(),
      );
      if (isAppUpdateSnapshot(snapshot)) this.applySnapshot(snapshot);
    } catch {
      // Host state stays at the optimistic default until the next push event.
    }
  }

  private async pushAutoCheck(enabled: boolean): Promise<void> {
    if (this.disposed) return;
    try {
      const snapshot = expectSuccess(
        await this.endpoints.hostCommands.host_update_set_auto_check({ enabled }),
      );
      if (isAppUpdateSnapshot(snapshot)) this.applySnapshot(snapshot);
    } catch {
      // Sync failures stay silent; the setting still persists locally.
    }
  }

  private applySnapshot(snapshot: unknown): void {
    if (this.disposed || !isAppUpdateSnapshot(snapshot)) return;
    this.snapshotSignal.set(Object.freeze({ ...snapshot }));
  }

  private fail(message: string, current: AppUpdateSnapshot): AppUpdateSnapshot {
    const next = Object.freeze({
      ...current,
      status: "error" as const,
      progress: null,
      error: message,
    });
    this.snapshotSignal.set(next);
    return next;
  }
}
