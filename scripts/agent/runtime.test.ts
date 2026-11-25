import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  findActiveRuntime,
  isPidAlive,
  readRuntimeMarker,
  removeRuntimeMarker,
  resolveUserDataDirs,
  RUNTIME_MARKER_FILE,
} from "./runtime";

describe("runtime marker", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "basalt-runtime-test-"));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  });

  describe("resolveUserDataDirs", () => {
    it("returns explicit directory when provided", () => {
      const explicit = path.join(tempDir, "custom-data");
      expect(resolveUserDataDirs(explicit)).toEqual([path.resolve(explicit)]);
    });

    it("returns non-empty candidate list when no explicit directory is provided", () => {
      const dirs = resolveUserDataDirs();
      expect(dirs.length).toBeGreaterThan(0);
      expect(dirs[0]).toContain("basalt");
    });
  });

  describe("isPidAlive", () => {
    it("reports current process as alive", () => {
      expect(isPidAlive(process.pid)).toBe(true);
    });

    it("reports non-existent or invalid PID as dead", () => {
      expect(isPidAlive(-1)).toBe(false);
      expect(isPidAlive(0)).toBe(false);
      // High PID that does not exist
      expect(isPidAlive(9999999)).toBe(false);
    });
  });

  describe("read and remove runtime marker", () => {
    it("reads valid marker from disk", () => {
      const markerData = {
        pid: process.pid,
        mode: "dev",
        cdpPort: 9222,
        vitePort: 1425,
        startedAt: new Date().toISOString(),
        userData: tempDir,
      };
      fs.writeFileSync(
        path.join(tempDir, RUNTIME_MARKER_FILE),
        JSON.stringify(markerData, null, 2),
      );

      const marker = readRuntimeMarker(tempDir);
      expect(marker).not.toBeNull();
      expect(marker?.pid).toBe(process.pid);
      expect(marker?.mode).toBe("dev");
      expect(marker?.cdpPort).toBe(9222);
    });

    it("returns null for non-existent marker", () => {
      expect(readRuntimeMarker(tempDir)).toBeNull();
    });

    it("removes marker when pid matches", () => {
      const markerPath = path.join(tempDir, RUNTIME_MARKER_FILE);
      fs.writeFileSync(
        markerPath,
        JSON.stringify({ pid: 1234, mode: "agent" }),
      );

      // Mismatched expected PID
      const removedMismatch = removeRuntimeMarker(tempDir, 5678);
      expect(removedMismatch).toBe(false);
      expect(fs.existsSync(markerPath)).toBe(true);

      // Matching PID
      const removedMatch = removeRuntimeMarker(tempDir, 1234);
      expect(removedMatch).toBe(true);
      expect(fs.existsSync(markerPath)).toBe(false);
    });
  });

  describe("findActiveRuntime", () => {
    it("returns active marker if process is alive", () => {
      const markerPath = path.join(tempDir, RUNTIME_MARKER_FILE);
      fs.writeFileSync(
        markerPath,
        JSON.stringify({
          pid: process.pid,
          mode: "packaged",
          userData: tempDir,
        }),
      );

      const active = findActiveRuntime(tempDir);
      expect(active).not.toBeNull();
      expect(active?.marker.pid).toBe(process.pid);
      expect(active?.marker.mode).toBe("packaged");
    });

    it("cleans up stale marker and returns null if process is dead", () => {
      const markerPath = path.join(tempDir, RUNTIME_MARKER_FILE);
      fs.writeFileSync(
        markerPath,
        JSON.stringify({
          pid: 9999999,
          mode: "dev",
          userData: tempDir,
        }),
      );

      const active = findActiveRuntime(tempDir);
      expect(active).toBeNull();
      expect(fs.existsSync(markerPath)).toBe(false);
    });
  });
});
