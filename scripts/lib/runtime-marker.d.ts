export const RUNTIME_MARKER_FILE: string;

export interface BasaltRuntimeMarker {
  pid: number;
  mode: "dev" | "agent" | "packaged";
  cdpPort?: number;
  vitePort?: number;
  startedAt: string;
  userData: string;
}

export function getRuntimeMarkerPath(userDataDir: string): string;

export function writeRuntimeMarker(params: {
  userData: string;
  mode: "dev" | "agent" | "packaged";
  cdpPort?: number;
  vitePort?: number;
}): BasaltRuntimeMarker;

export function resolveUserDataDirs(explicitDir?: string): string[];

export function isPidAlive(pid: number): boolean;

export function readRuntimeMarker(userDataDir: string): BasaltRuntimeMarker | null;

export function removeRuntimeMarker(userDataDir: string, expectedPid?: number): boolean;

export function findActiveRuntime(explicitDir?: string): {
  marker: BasaltRuntimeMarker;
  userDataDir: string;
  markerPath: string;
} | null;
