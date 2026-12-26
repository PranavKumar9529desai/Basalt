/** Opt-in IPC timing hook for benchmark telemetry. Per-transport owner state; null by default. */

export interface PlatformIpcTiming {
  cmd: string;
  dispatchMs: number;
  roundTripMs: number;
}

export type IpcTimingListener = (timing: PlatformIpcTiming) => void;

export interface IpcTimingHook {
  setListener(listener: IpcTimingListener | null): void;
  hasListener(): boolean;
  emit(cmd: string, dispatchMs: number): void;
}

/** One timing hook owned by a single DirectTransport instance. */
export function createIpcTimingHook(): IpcTimingHook {
  let listener: IpcTimingListener | null = null;
  return {
    setListener(next: IpcTimingListener | null): void {
      listener = next;
    },
    hasListener(): boolean {
      return listener !== null;
    },
    emit(cmd: string, dispatchMs: number): void {
      listener?.({
        cmd,
        dispatchMs,
        roundTripMs: performance.now() - dispatchMs,
      });
    },
  };
}
