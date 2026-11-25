import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const RUNTIME_MARKER_FILE = "basalt-runtime.json";

export function getRuntimeMarkerPath(userDataDir) {
  return path.join(userDataDir, RUNTIME_MARKER_FILE);
}

export function writeRuntimeMarker(params) {
  const marker = {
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
    fs.writeFileSync(markerPath, JSON.stringify(marker, null, 2), "utf-8");
  } catch (err) {
    console.warn(`[runtimeMarker] Failed to write ${markerPath}:`, err);
  }
  return marker;
}

export function resolveUserDataDirs(explicitDir) {
  if (explicitDir) {
    return [path.resolve(explicitDir)];
  }
  const home = os.homedir();
  const platform = process.platform;
  if (platform === "win32") {
    const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
    return [path.join(appData, "basalt"), path.join(appData, "Basalt")];
  }
  if (platform === "darwin") {
    const appSupport = path.join(home, "Library", "Application Support");
    return [path.join(appSupport, "basalt"), path.join(appSupport, "Basalt")];
  }
  const configHome = process.env.XDG_CONFIG_HOME || path.join(home, ".config");
  return [path.join(configHome, "basalt"), path.join(configHome, "Basalt")];
}

export function isPidAlive(pid) {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === "EPERM");
  }
}

export function readRuntimeMarker(userDataDir) {
  const markerPath = getRuntimeMarkerPath(userDataDir);
  try {
    if (!fs.existsSync(markerPath)) return null;
    const content = fs.readFileSync(markerPath, "utf-8");
    const parsed = JSON.parse(content);
    if (typeof parsed.pid === "number" && typeof parsed.mode === "string") {
      return parsed;
    }
  } catch {
    // Ignore read or parse errors
  }
  return null;
}

export function removeRuntimeMarker(userDataDir, expectedPid) {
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

export function findActiveRuntime(explicitDir) {
  const dirs = resolveUserDataDirs(explicitDir);
  for (const dir of dirs) {
    const marker = readRuntimeMarker(dir);
    if (marker) {
      if (isPidAlive(marker.pid)) {
        return { marker, userDataDir: dir, markerPath: getRuntimeMarkerPath(dir) };
      }
      removeRuntimeMarker(dir, marker.pid);
    }
  }
  return null;
}
