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
