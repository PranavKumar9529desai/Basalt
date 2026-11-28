import { RunOnceScheduler } from "@workspace/utils";
import type { WorkspaceSnapshot } from "../../features/vault/types";

export const DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS = 1000;

export interface WorkspaceSnapshotRead {
  snapshot: WorkspaceSnapshot;
  revision: number;
}

export interface WorkspaceSnapshotReader {
  read(): WorkspaceSnapshotRead;
}

export interface WorkspaceSnapshotWriteOptions {
  immediate: boolean;
}

export interface WorkspaceSnapshotWriterSink {
  write(
    snapshot: WorkspaceSnapshot,
    options: WorkspaceSnapshotWriteOptions,
  ): Promise<void>;
}

export type FlushVerdict =
  | { status: "durable"; revision: number }
  | { status: "failed"; revision: number; reason: unknown };

export interface WorkspaceSnapshotWriterOptions {
  reader: WorkspaceSnapshotReader;
  sink: WorkspaceSnapshotWriterSink;
  debounceMs?: number;
  prepare?: () => Promise<void>;
}

export interface WorkspaceSnapshotWriter {
  readonly isScheduled: boolean;
  schedule(delayMs?: number): void;
  flush(options?: { immediate?: boolean }): Promise<FlushVerdict>;
  runWhileHydrating<T>(fn: () => T): T;
  reset(): void;
  dispose(): void;
}

export function createWorkspaceSnapshotWriter({
  reader,
  sink,
  debounceMs = DEFAULT_WORKSPACE_SAVE_DEBOUNCE_MS,
  prepare,
}: WorkspaceSnapshotWriterOptions): WorkspaceSnapshotWriter {
  let hydrationDepth = 0;
  let lastPersistedRevision: number | undefined;
  let inFlight: Promise<FlushVerdict> | null = null;
  let immediateRequested = false;

  const scheduler = new RunOnceScheduler(() => {
    // Read and write failures are returned as verdicts, so flush has no rejection left to handle.
    void flush();
  }, debounceMs);

  async function writeNewest(): Promise<FlushVerdict> {
    if (prepare) {
      try {
        await prepare();
      } catch (reason) {
        return { status: "failed", revision: -1, reason };
      }
    }

    for (;;) {
      let current: WorkspaceSnapshotRead;
      try {
        current = reader.read();
      } catch (reason) {
        return {
          status: "failed",
          revision: lastPersistedRevision ?? -1,
          reason,
        };
      }

      if (current.revision === lastPersistedRevision) {
        return { status: "durable", revision: current.revision };
      }

      try {
        await sink.write(current.snapshot, { immediate: immediateRequested });
      } catch (reason) {
        return { status: "failed", revision: current.revision, reason };
      }
      lastPersistedRevision = current.revision;
    }
  }

  function flush(options?: { immediate?: boolean }): Promise<FlushVerdict> {
    scheduler.cancel();
    if (options?.immediate) immediateRequested = true;
    if (inFlight) return inFlight;

    const pending = writeNewest().finally(() => {
      inFlight = null;
      immediateRequested = false;
    });
    inFlight = pending;
    return pending;
  }

  return {
    get isScheduled(): boolean {
      return scheduler.isScheduled;
    },
    schedule(delayMs = debounceMs): void {
      if (hydrationDepth > 0 || scheduler.isDisposed) return;
      scheduler.schedule(delayMs);
    },
    flush,
    runWhileHydrating<T>(fn: () => T): T {
      hydrationDepth += 1;
      scheduler.cancel();
      try {
        return fn();
      } finally {
        hydrationDepth -= 1;
      }
    },
    reset(): void {
      scheduler.cancel();
      lastPersistedRevision = undefined;
    },
    dispose(): void {
      scheduler.dispose();
    },
  };
}
