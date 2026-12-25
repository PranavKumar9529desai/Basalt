import { RunOnceScheduler } from "@workspace/utils";
import type { WorkspaceSnapshotV5 } from "./schema";

export const WORKSPACE_SAVE_DEBOUNCE_MS = 1000;
/** First failed-write retry delay; each later retry doubles it. */
export const WORKSPACE_SAVE_RETRY_BASE_MS = 1000;
/** Bounded retries after the initial failed write, then the layout stays dirty. */
export const WORKSPACE_SAVE_MAX_RETRIES = 5;

export type PersistenceFlushOutcome = "clean" | "written" | "failed";

export interface PersistenceWriteOptions {
  /** `true` for quit and vault-switch writes (durable commit). */
  immediate: boolean;
}

export interface PersistenceFlushOptions {
  /** Write even when layout geometry is clean, harvesting live view states. */
  forceHarvest?: boolean;
}

export interface PersistenceControllerOptions {
  /** Reads the current layout at write time. */
  capture: () => WorkspaceSnapshotV5;
  write: (
    snapshot: WorkspaceSnapshotV5,
    options: PersistenceWriteOptions,
  ) => Promise<void> | void;
  debounceMs?: number;
}

/** Coalesces layout writes and holds them until the layout is ready. */
export class WorkspacePersistenceController {
  private readonly scheduler: RunOnceScheduler;
  private readonly retryScheduler: RunOnceScheduler;
  private readonly capture: () => WorkspaceSnapshotV5;
  private readonly write: PersistenceControllerOptions["write"];
  private ready = false;
  private disposed = false;
  private dirty = false;
  private inFlight: Promise<PersistenceFlushOutcome> | null = null;
  private lastError: unknown = null;
  private retryAttempt = 0;

  constructor(options: PersistenceControllerOptions) {
    this.capture = options.capture;
    this.write = options.write;
    this.scheduler = new RunOnceScheduler(() => {
      void this.drain(false, false);
    }, options.debounceMs ?? WORKSPACE_SAVE_DEBOUNCE_MS);
    this.retryScheduler = new RunOnceScheduler(() => {
      void this.drain(false, false);
    }, WORKSPACE_SAVE_RETRY_BASE_MS);
  }

  get layoutReady(): boolean {
    return this.ready;
  }

  get isScheduled(): boolean {
    return this.scheduler.isScheduled || this.retryScheduler.isScheduled;
  }

  get isDirty(): boolean {
    return this.dirty;
  }

  get lastWriteError(): unknown {
    return this.lastError;
  }

  /** Opens the write gate once initial hydration has committed. */
  markLayoutReady(): void {
    if (this.disposed) return;
    this.ready = true;
  }

  /** Records a layout change. Calls before the layout is ready are ignored. */
  schedule(): void {
    if (this.disposed || !this.ready) return;
    this.dirty = true;
    this.retryAttempt = 0;
    this.retryScheduler.cancel();
    this.scheduler.schedule();
  }

  /**
   * Cancels the pending debounce and writes now when dirty. With
   * `forceHarvest`, the write runs on a clean layout too, so the capture
   * harvests current view states into `file_view_states`.
   */
  flush(options: PersistenceFlushOptions = {}): Promise<PersistenceFlushOutcome> {
    this.scheduler.cancel();
    this.retryScheduler.cancel();
    this.retryAttempt = 0;
    return this.drain(true, options.forceHarvest ?? false);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ready = false;
    this.dirty = false;
    this.retryAttempt = 0;
    this.scheduler.dispose();
    this.retryScheduler.dispose();
  }

  private async drain(
    immediate: boolean,
    forceHarvest: boolean,
  ): Promise<PersistenceFlushOutcome> {
    while (this.inFlight) await this.inFlight;
    if (this.disposed || !this.ready || (!this.dirty && !forceHarvest)) {
      return "clean";
    }
    this.dirty = false;
    const pending = this.writeSnapshot(immediate);
    this.inFlight = pending;
    try {
      return await pending;
    } finally {
      this.inFlight = null;
    }
  }

  private async writeSnapshot(
    immediate: boolean,
  ): Promise<PersistenceFlushOutcome> {
    try {
      await this.write(this.capture(), { immediate });
      this.lastError = null;
      this.retryAttempt = 0;
      this.retryScheduler.cancel();
      return "written";
    } catch (error) {
      this.lastError = error;
      this.dirty = true;
      this.scheduleRetry();
      return "failed";
    }
  }

  /** Retry a failed write on its own; a pending debounce already covers it. */
  private scheduleRetry(): void {
    if (this.disposed || !this.ready || this.scheduler.isScheduled) return;
    if (this.retryAttempt >= WORKSPACE_SAVE_MAX_RETRIES) return;
    const delay = WORKSPACE_SAVE_RETRY_BASE_MS * 2 ** this.retryAttempt;
    this.retryAttempt += 1;
    this.retryScheduler.schedule(delay);
  }
}
