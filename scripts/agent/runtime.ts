import {
  findActiveRuntime as findActiveRuntimeMjs,
  getRuntimeMarkerPath as getRuntimeMarkerPathMjs,
  isPidAlive as isPidAliveMjs,
  readRuntimeMarker as readRuntimeMarkerMjs,
  removeRuntimeMarker as removeRuntimeMarkerMjs,
  resolveUserDataDirs as resolveUserDataDirsMjs,
  RUNTIME_MARKER_FILE,
} from "../lib/runtime-marker.mjs";

export type AppMode = "dev" | "agent" | "packaged";

export interface BasaltRuntimeMarker {
  pid: number;
  mode: AppMode;
  cdpPort?: number;
  vitePort?: number;
  startedAt: string;
  userData: string;
}

export { RUNTIME_MARKER_FILE };

export function getRuntimeMarkerPath(userDataDir: string): string {
  return getRuntimeMarkerPathMjs(userDataDir);
}

export function resolveUserDataDirs(explicitDir?: string): string[] {
  return resolveUserDataDirsMjs(explicitDir);
}

export function isPidAlive(pid: number): boolean {
  return isPidAliveMjs(pid);
}

export function readRuntimeMarker(userDataDir: string): BasaltRuntimeMarker | null {
  return readRuntimeMarkerMjs(userDataDir) as BasaltRuntimeMarker | null;
}

export function removeRuntimeMarker(userDataDir: string, expectedPid?: number): boolean {
  return removeRuntimeMarkerMjs(userDataDir, expectedPid);
}

/** Cold Vite starts outlast the old fixed window; readiness is registry presence, waited out for this long. */
export const DEFAULT_READY_TIMEOUT_MS = 180_000;

/** Env override for the readiness budget; invalid values fall back to the default. */
export function resolveReadyTimeoutMs(
  raw: string | undefined,
  fallback = DEFAULT_READY_TIMEOUT_MS,
): number {
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Readiness for an agent instance is the registry handle answering over CDP. */
export function isRegistryReady(state: { state: string }): boolean {
  return state.state === "present";
}

export type InstanceReadyOutcome = "ready" | "timeout" | "exited";

export interface WaitForInstanceReadyOptions {
  timeoutMs: number;
  isAlive: () => boolean;
  probeReady: () => Promise<boolean>;
  pollMs?: number;
  onPoll?: () => void | Promise<void>;
}

/**
 * Poll `probeReady` until it reports the registry present, the launcher exits,
 * or the budget runs out. Callers write their instance marker before calling
 * this, so the instance stays discoverable while it warms up and after a
 * failed wait.
 */
export async function waitForInstanceReady(
  options: WaitForInstanceReadyOptions,
): Promise<InstanceReadyOutcome> {
  const pollMs = options.pollMs ?? 500;
  const deadline = Date.now() + options.timeoutMs;
  while (Date.now() < deadline) {
    if (!options.isAlive()) return "exited";
    await options.onPoll?.();
    let ready = false;
    try {
      ready = await options.probeReady();
    } catch {
      ready = false;
    }
    if (ready) return "ready";
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return options.isAlive() ? "timeout" : "exited";
}

export function findActiveRuntime(explicitDir?: string): {
  marker: BasaltRuntimeMarker;
  userDataDir: string;
  markerPath: string;
} | null {
  return findActiveRuntimeMjs(explicitDir) as {
    marker: BasaltRuntimeMarker;
    userDataDir: string;
    markerPath: string;
  } | null;
}
