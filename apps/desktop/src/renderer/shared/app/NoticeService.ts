/**
 * Host-owned imperative notice and recovery-toast state service (ADR-0149 /
 * ADR-0151). Pure TypeScript backed by the single `@workspace/utils/pure`
 * signal core with zero React dependencies and zero module-level mutable state.
 */
import { signal, type ReadonlySignal } from "@workspace/utils/pure";

export type NoticeScope = "vault" | "host";
export type NoticeSource = "host" | "plugin";

export interface NoticeAction {
  readonly label: string;
  readonly onClick: () => void;
}

export interface NoticeEntry {
  readonly id: string;
  readonly message: string;
  readonly description?: string;
  readonly scope: NoticeScope;
  readonly source: NoticeSource;
  readonly pluginId?: string;
  readonly action?: NoticeAction;
  readonly createdAt: number;
}

export interface ShowNoticeInput {
  readonly id?: string;
  readonly message: string;
  readonly description?: string;
  readonly scope?: NoticeScope;
  readonly source?: NoticeSource;
  readonly pluginId?: string;
  readonly timeoutMs?: number;
  readonly action?: NoticeAction;
}

const DEFAULT_RECOVERY_TOAST_MS = 6000;

export class NoticeService {
  private readonly noticesSignal = signal<readonly NoticeEntry[]>([]);
  private readonly recoveredPathSignal = signal<string | null>(null);
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null;
  private nextId = 0;
  private disposed = false;

  readonly notices: ReadonlySignal<readonly NoticeEntry[]> = this.noticesSignal;
  readonly recoveredPath: ReadonlySignal<string | null> = this.recoveredPathSignal;

  show(input: ShowNoticeInput): string {
    if (this.disposed) return "";
    const id = input.id ?? `notice-${++this.nextId}`;
    this.clearTimer(id);

    const entry: NoticeEntry = {
      id,
      message: input.message,
      ...(input.description !== undefined ? { description: input.description } : {}),
      scope: input.scope ?? "vault",
      source: input.source ?? "host",
      ...(input.pluginId !== undefined ? { pluginId: input.pluginId } : {}),
      ...(input.action !== undefined ? { action: input.action } : {}),
      createdAt: Date.now(),
    };

    const current = this.noticesSignal.get();
    const index = current.findIndex((item) => item.id === id);
    if (index >= 0) {
      const next = current.slice();
      next[index] = entry;
      this.noticesSignal.set(next);
    } else {
      this.noticesSignal.set([...current, entry]);
    }

    if (input.timeoutMs !== undefined && input.timeoutMs > 0) {
      this.timers.set(
        id,
        setTimeout(() => {
          this.timers.delete(id);
          this.dismiss(id);
        }, input.timeoutMs),
      );
    }
    return id;
  }

  dismiss(id: string): void {
    this.clearTimer(id);
    const current = this.noticesSignal.get();
    if (!current.some((item) => item.id === id)) return;
    this.noticesSignal.set(current.filter((item) => item.id !== id));
  }

  clear(filter?: { scope?: NoticeScope; source?: NoticeSource }): void {
    if (!filter) {
      for (const timer of this.timers.values()) clearTimeout(timer);
      this.timers.clear();
      if (this.noticesSignal.get().length > 0) {
        this.noticesSignal.set([]);
      }
      return;
    }
    const kept: NoticeEntry[] = [];
    let changed = false;
    for (const item of this.noticesSignal.get()) {
      const matchesScope =
        filter.scope === undefined || item.scope === filter.scope;
      const matchesSource =
        filter.source === undefined || item.source === filter.source;
      if (matchesScope && matchesSource) {
        this.clearTimer(item.id);
        changed = true;
      } else {
        kept.push(item);
      }
    }
    if (changed) this.noticesSignal.set(kept);
  }

  showRecoveryRestored(
    path: string,
    timeoutMs: number = DEFAULT_RECOVERY_TOAST_MS,
  ): void {
    if (this.disposed) return;
    this.clearRecoveryTimer();
    this.recoveredPathSignal.set(path);
    if (timeoutMs > 0) {
      this.recoveryTimer = setTimeout(() => {
        this.recoveryTimer = null;
        this.recoveredPathSignal.set(null);
      }, timeoutMs);
    }
  }

  dismissRecoveryRestored(): void {
    this.clearRecoveryTimer();
    if (this.recoveredPathSignal.get() !== null) {
      this.recoveredPathSignal.set(null);
    }
  }

  /** Clear ephemeral vault-scoped notices and recovery toast across vault switch. */
  clearForVaultSwitch(): void {
    this.clear({ scope: "vault" });
    this.dismissRecoveryRestored();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    this.dismissRecoveryRestored();
  }

  private clearTimer(id: string): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
  }

  private clearRecoveryTimer(): void {
    if (this.recoveryTimer !== null) {
      clearTimeout(this.recoveryTimer);
      this.recoveryTimer = null;
    }
  }
}
