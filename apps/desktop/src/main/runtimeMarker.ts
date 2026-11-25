import {
  getRuntimeMarkerPath as getRuntimeMarkerPathMjs,
  isPidAlive as isPidAliveMjs,
  readRuntimeMarker as readRuntimeMarkerMjs,
  removeRuntimeMarker as removeRuntimeMarkerMjs,
  writeRuntimeMarker as writeRuntimeMarkerMjs,
  RUNTIME_MARKER_FILE,
} from '../../../../scripts/lib/runtime-marker.mjs';

export type AppMode = 'dev' | 'agent' | 'packaged';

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

export function writeRuntimeMarker(params: {
  userData: string;
  mode: AppMode;
  cdpPort?: number;
  vitePort?: number;
}): BasaltRuntimeMarker {
  return writeRuntimeMarkerMjs(params) as BasaltRuntimeMarker;
}

export function readRuntimeMarker(userDataDir: string): BasaltRuntimeMarker | null {
  return readRuntimeMarkerMjs(userDataDir) as BasaltRuntimeMarker | null;
}

export function removeRuntimeMarker(userDataDir: string, expectedPid?: number): boolean {
  return removeRuntimeMarkerMjs(userDataDir, expectedPid);
}

export function isPidAlive(pid: number): boolean {
  return isPidAliveMjs(pid);
}
