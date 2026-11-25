import fs from 'node:fs';
import path from 'node:path';

export type AppMode = 'dev' | 'agent' | 'packaged';

export interface BasaltRuntimeMarker {
  pid: number;
  mode: AppMode;
  cdpPort?: number;
  vitePort?: number;
  startedAt: string;
  userData: string;
}

export const RUNTIME_MARKER_FILE = 'basalt-runtime.json';

export function getRuntimeMarkerPath(userDataDir: string): string {
  return path.join(userDataDir, RUNTIME_MARKER_FILE);
}

export function writeRuntimeMarker(params: {
  userData: string;
  mode: AppMode;
  cdpPort?: number;
  vitePort?: number;
}): BasaltRuntimeMarker {
  const marker: BasaltRuntimeMarker = {
    pid: process.pid,
    mode: params.mode,
    cdpPort: params.cdpPort,
    vitePort: params.vitePort,
    startedAt: new Date().toISOString(),
    userData: params.userData,
  };

  const markerPath = getRuntimeMarkerPath(params.userData);
  try {
    fs.mkdirSync(params.userData, { recursive: true });
    fs.writeFileSync(markerPath, JSON.stringify(marker, null, 2), 'utf-8');
  } catch (err) {
    console.warn(`[runtimeMarker] Failed to write ${markerPath}:`, err);
  }
  return marker;
}

export function readRuntimeMarker(userDataDir: string): BasaltRuntimeMarker | null {
  const markerPath = getRuntimeMarkerPath(userDataDir);
  try {
    if (!fs.existsSync(markerPath)) return null;
    const content = fs.readFileSync(markerPath, 'utf-8');
    const parsed = JSON.parse(content) as Partial<BasaltRuntimeMarker>;
    if (typeof parsed.pid === 'number' && typeof parsed.mode === 'string') {
      return parsed as BasaltRuntimeMarker;
    }
  } catch {
    // Ignore invalid JSON or read errors
  }
  return null;
}

export function removeRuntimeMarker(userDataDir: string, expectedPid?: number): boolean {
  const markerPath = getRuntimeMarkerPath(userDataDir);
  try {
    if (!fs.existsSync(markerPath)) return false;
    if (expectedPid !== undefined) {
      const existing = readRuntimeMarker(userDataDir);
      if (existing && existing.pid !== expectedPid) {
        return false;
      }
    }
    fs.unlinkSync(markerPath);
    return true;
  } catch {
    return false;
  }
}

export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === 'EPERM';
  }
}
