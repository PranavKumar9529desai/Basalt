/** Opt-in IPC timing hook for benchmark telemetry; null by default. */

export interface PlatformIpcTiming {
  cmd: string;
  dispatchMs: number;
  roundTripMs: number;
}

export type IpcTimingListener = (timing: PlatformIpcTiming) => void;

let ipcTimingListener: IpcTimingListener | null = null;

export function setIpcTimingListener(listener: IpcTimingListener | null): void {
  ipcTimingListener = listener;
}

export function hasIpcTimingListener(): boolean {
  return ipcTimingListener !== null;
}

export function emitIpcTiming(cmd: string, dispatchMs: number): void {
  ipcTimingListener?.({
    cmd,
    dispatchMs,
    roundTripMs: performance.now() - dispatchMs,
  });
}
