import {
  WorkspacePersistenceController,
  type PersistenceControllerOptions,
  type PersistenceFlushOptions,
  type PersistenceFlushOutcome,
} from "../persistence/PersistenceController";
import {
  createDefaultWorkspaceSnapshot,
  hydrateWorkspaceSnapshot,
  type WorkspaceHydrationOptions,
  type WorkspaceHydrationResult,
} from "../persistence/hydrate";
import type { WorkspaceSnapshotV5 } from "../persistence/schema";
import { validateWorkspaceSnapshot } from "../persistence/validate";

export interface WorkspaceRuntimeControllerOptions {
  vaultPath?: string;
  createDefault?: () => WorkspaceSnapshotV5;
  write?: PersistenceControllerOptions["write"];
  debounceMs?: number;
}

export interface WorkspaceRuntimeHydrateOptions {
  lastKnownGood?: unknown;
}

type SnapshotListener = (snapshot: WorkspaceSnapshotV5) => void;

export class WorkspaceRuntimeController {
  private readonly vaultPath: string | undefined;
  private readonly createDefault: () => WorkspaceSnapshotV5;
  private readonly write: PersistenceControllerOptions["write"];
  private readonly debounceMs: number | undefined;
  private readonly listeners = new Set<SnapshotListener>();
  private snapshot: WorkspaceSnapshotV5;
  private persistenceController: WorkspacePersistenceController;
  private disposed = false;

  constructor(options: WorkspaceRuntimeControllerOptions = {}) {
    this.vaultPath = options.vaultPath;
    this.createDefault = options.createDefault ?? createDefaultWorkspaceSnapshot;
    this.write = options.write ?? (() => undefined);
    this.debounceMs = options.debounceMs;
    this.snapshot = this.createDefault();
    this.persistenceController = this.buildPersistence();
  }

  private buildPersistence(): WorkspacePersistenceController {
    const options: PersistenceControllerOptions = {
      capture: () => this.snapshot,
      write: (snapshot, writeOptions) => this.write(snapshot, writeOptions),
    };
    if (this.debounceMs !== undefined) options.debounceMs = this.debounceMs;
    return new WorkspacePersistenceController(options);
  }

  get persistence(): WorkspacePersistenceController {
    return this.persistenceController;
  }

  getSnapshot(): WorkspaceSnapshotV5 {
    return this.snapshot;
  }

  hydrate(
    raw: unknown,
    options: WorkspaceRuntimeHydrateOptions = {},
  ): WorkspaceHydrationResult {
    if (this.disposed) {
      return { snapshot: this.snapshot, source: "default", reasons: [] };
    }
    const hydrationOptions: WorkspaceHydrationOptions = {
      createDefault: this.createDefault,
    };
    if (this.vaultPath !== undefined) hydrationOptions.vaultPath = this.vaultPath;
    if (options.lastKnownGood !== undefined) {
      hydrationOptions.lastKnownGood = options.lastKnownGood;
    }
    const result = hydrateWorkspaceSnapshot(raw, hydrationOptions);
    this.snapshot = result.snapshot;
    this.publish();
    return result;
  }

  setSnapshot(raw: unknown): boolean {
    if (this.disposed) return false;
    const validated = validateWorkspaceSnapshot(raw);
    if (!validated.ok) return false;
    this.snapshot = validated.snapshot;
    this.publish();
    return true;
  }

  markLayoutReady(): void {
    if (this.disposed) return;
    this.persistenceController.markLayoutReady();
  }

  schedule(): void {
    if (this.disposed) return;
    this.persistenceController.schedule();
  }

  flush(
    options?: PersistenceFlushOptions,
  ): Promise<PersistenceFlushOutcome> {
    if (this.disposed) return Promise.resolve("clean");
    return options
      ? this.persistenceController.flush(options)
      : this.persistenceController.flush();
  }

  subscribe(listener: SnapshotListener): () => void {
    if (this.disposed) return () => {};
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private publish(): void {
    if (this.disposed) return;
    for (const listener of this.listeners) listener(this.snapshot);
  }

  reset(): void {
    if (this.disposed) return;
    this.persistenceController.dispose();
    this.persistenceController = this.buildPersistence();
    this.snapshot = this.createDefault();
    this.publish();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.persistenceController.dispose();
    this.snapshot = this.createDefault();
    this.listeners.clear();
  }
}

export function createWorkspaceRuntimeController(
  options?: WorkspaceRuntimeControllerOptions,
): WorkspaceRuntimeController {
  return new WorkspaceRuntimeController(options);
}
