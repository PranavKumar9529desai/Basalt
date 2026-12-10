import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  agentPortResolutionLines,
  type DevInstanceMarker,
  getAvailablePort,
  getDevInstanceMarkerPath,
  listActiveDevInstances,
  listAllDevInstanceMarkers,
  readDevInstanceMarker,
  removeDevInstanceMarker,
  resolveActiveInstance,
  resolveArtifactPath,
  stopDevInstance,
  writeDevInstanceMarker,
  writePrivateConfig,
} from "./instance";
import {
  isRegistryReady,
  resolveReadyTimeoutMs,
  waitForInstanceReady,
} from "./runtime";

describe("dev instance management", () => {
  let tempWorktree: string;

  beforeEach(() => {
    tempWorktree = fs.mkdtempSync(path.join(os.tmpdir(), "basalt-instance-test-"));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempWorktree, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  });

  describe("markers lifecycle", () => {
    it("writes and reads a dev instance marker", () => {
      const marker: DevInstanceMarker = {
        id: "test-inst-1",
        pgid: -1234,
        wrapperPid: 1234,
        electronPid: 1235,
        vitePid: 1236,
        cdpPort: 9230,
        vitePort: 1430,
        worktree: tempWorktree,
        sourceVault: "/tmp/source",
        vaultCopy: "/tmp/copy",
        runtimeDir: "/tmp/runtime",
        artifactDir: path.join(tempWorktree, ".basalt", "artifacts", "test-inst-1"),
        startedAt: new Date().toISOString(),
      };

      writeDevInstanceMarker(marker);

      const markerFile = getDevInstanceMarkerPath(tempWorktree, "test-inst-1");
      expect(fs.existsSync(markerFile)).toBe(true);

      const read = readDevInstanceMarker(tempWorktree, "test-inst-1");
      expect(read).not.toBeNull();
      expect(read?.id).toBe("test-inst-1");
      expect(read?.cdpPort).toBe(9230);
      expect(read?.vitePort).toBe(1430);

      const all = listAllDevInstanceMarkers(tempWorktree);
      expect(all).toHaveLength(1);
      expect(all[0].id).toBe("test-inst-1");

      const removed = removeDevInstanceMarker(tempWorktree, "test-inst-1");
      expect(removed).toBe(true);
      expect(fs.existsSync(markerFile)).toBe(false);
    });
  });

  describe("active and stale instance detection", () => {
    it("separates active process markers from dead process markers", () => {
      const activeMarker: DevInstanceMarker = {
        id: "active-inst",
        pgid: -process.pid,
        wrapperPid: process.pid,
        electronPid: process.pid,
        cdpPort: 9240,
        vitePort: 1440,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir: "/tmp/runtime",
        artifactDir: "/tmp/artifacts",
        startedAt: new Date().toISOString(),
      };
      const deadMarker: DevInstanceMarker = {
        id: "dead-inst",
        pgid: -9999999,
        wrapperPid: 9999999,
        electronPid: 9999999,
        cdpPort: 9241,
        vitePort: 1441,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir: "/tmp/runtime",
        artifactDir: "/tmp/artifacts",
        startedAt: new Date().toISOString(),
      };

      writeDevInstanceMarker(activeMarker);
      writeDevInstanceMarker(deadMarker);

      const { active, stale } = listActiveDevInstances(tempWorktree);
      expect(active).toHaveLength(1);
      expect(active[0].id).toBe("active-inst");
      expect(stale).toHaveLength(1);
      expect(stale[0].id).toBe("dead-inst");
    });
  });

  describe("resolveActiveInstance", () => {
    it("auto-binds to the sole active instance", () => {
      const marker: DevInstanceMarker = {
        id: "sole-inst",
        pgid: -process.pid,
        wrapperPid: process.pid,
        electronPid: process.pid,
        cdpPort: 9255,
        vitePort: 1455,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir: "/tmp/runtime",
        artifactDir: "/tmp/artifacts",
        startedAt: new Date().toISOString(),
      };
      writeDevInstanceMarker(marker);

      const res = resolveActiveInstance(tempWorktree);
      expect(res.error).toBeUndefined();
      expect(res.marker).not.toBeNull();
      expect(res.marker?.id).toBe("sole-inst");
      expect(res.marker?.cdpPort).toBe(9255);
    });

    it("errors when multiple active instances exist without disambiguation", () => {
      const marker1: DevInstanceMarker = {
        id: "inst-1",
        pgid: -process.pid,
        wrapperPid: process.pid,
        electronPid: process.pid,
        cdpPort: 9251,
        vitePort: 1451,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir: "/tmp/runtime",
        artifactDir: "/tmp/artifacts",
        startedAt: new Date().toISOString(),
      };
      const marker2: DevInstanceMarker = {
        id: "inst-2",
        pgid: -process.pid,
        wrapperPid: process.pid,
        electronPid: process.pid,
        cdpPort: 9252,
        vitePort: 1452,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir: "/tmp/runtime",
        artifactDir: "/tmp/artifacts",
        startedAt: new Date().toISOString(),
      };
      writeDevInstanceMarker(marker1);
      writeDevInstanceMarker(marker2);

      const res = resolveActiveInstance(tempWorktree);
      expect(res.marker).toBeNull();
      expect(res.error).toContain("Multiple active dev instances found");
      expect(res.error).toContain("Disambiguate with --instance <id>");

      // Disambiguation with explicit ID succeeds
      const explicitRes = resolveActiveInstance(tempWorktree, "inst-2");
      expect(explicitRes.error).toBeUndefined();
      expect(explicitRes.marker?.id).toBe("inst-2");
      expect(explicitRes.marker?.cdpPort).toBe(9252);
    });

    it("reports an error for non-existent or stale explicit instance ID", () => {
      const notFound = resolveActiveInstance(tempWorktree, "missing");
      expect(notFound.marker).toBeNull();
      expect(notFound.error).toContain('Dev instance "missing" not found');

      const deadMarker: DevInstanceMarker = {
        id: "stale-inst",
        pgid: -9999999,
        wrapperPid: 9999999,
        electronPid: 9999999,
        cdpPort: 9260,
        vitePort: 1460,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir: "/tmp/runtime",
        artifactDir: "/tmp/artifacts",
        startedAt: new Date().toISOString(),
      };
      writeDevInstanceMarker(deadMarker);

      const staleRes = resolveActiveInstance(tempWorktree, "stale-inst");
      expect(staleRes.marker).toBeNull();
      expect(staleRes.error).toContain("stale marker");
    });

    it("reports an error when only stale markers exist and does not silently delete them", () => {
      const deadMarker: DevInstanceMarker = {
        id: "stale-inst-only",
        pgid: -9999999,
        wrapperPid: 9999999,
        electronPid: 9999999,
        cdpPort: 9265,
        vitePort: 1465,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir: "/tmp/runtime",
        artifactDir: "/tmp/artifacts",
        startedAt: new Date().toISOString(),
      };
      writeDevInstanceMarker(deadMarker);

      const res = resolveActiveInstance(tempWorktree);
      expect(res.marker).toBeNull();
      expect(res.error).toContain("Found stale dev instance marker(s)");
      expect(res.error).toContain("bun run agent:dev --prune");
      // Marker must still exist, not silently deleted!
      expect(readDevInstanceMarker(tempWorktree, "stale-inst-only")).not.toBeNull();
    });
  });

  describe("getAvailablePort", () => {
    it("returns an open ephemeral port", async () => {
      const port = await getAvailablePort();
      expect(port).toBeGreaterThan(1024);
      expect(port).toBeLessThan(65536);
    });
  });

  describe("writePrivateConfig", () => {
    it("writes valid config.json pointing to the vault", () => {
      const dataDir = path.join(tempWorktree, "data");
      const vaultPath = path.join(tempWorktree, "vault");
      writePrivateConfig(dataDir, vaultPath);

      const configFile = path.join(dataDir, "com.basalt.desktop", "config.json");
      expect(fs.existsSync(configFile)).toBe(true);
      const parsed = JSON.parse(fs.readFileSync(configFile, "utf-8"));
      expect(parsed.last_vault).toBe(vaultPath);
      expect(parsed.vaults[0].path).toBe(vaultPath);
    });
  });

  describe("stopDevInstance and dirty guard", () => {
    it("refuses to stop when worktree is dirty without --force", async () => {
      // Initialize a real git repo in tempWorktree with .basalt/ ignored
      const { execSync } = await import("node:child_process");
      execSync("git init && git config user.email 'test@test.com' && git config user.name 'Test'", {
        cwd: tempWorktree,
        stdio: "ignore",
      });
      fs.writeFileSync(path.join(tempWorktree, ".gitignore"), "/.basalt/\n");
      fs.writeFileSync(path.join(tempWorktree, "README.md"), "hello");
      execSync("git add .gitignore README.md && git commit -m 'init'", { cwd: tempWorktree, stdio: "ignore" });

      // Make it dirty
      fs.writeFileSync(path.join(tempWorktree, "README.md"), "dirty change");

      const runtimeDir = path.join(tempWorktree, "runtime");
      fs.mkdirSync(runtimeDir, { recursive: true });

      const marker: DevInstanceMarker = {
        id: "dirty-test",
        pgid: -9999999,
        wrapperPid: 9999999,
        cdpPort: 9280,
        vitePort: 1480,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir,
        artifactDir: path.join(tempWorktree, "artifacts"),
        startedAt: new Date().toISOString(),
      };
      writeDevInstanceMarker(marker);

      // Stop without force should fail
      const failed = await stopDevInstance(marker);
      expect(failed.success).toBe(false);
      expect(failed.error).toContain("uncommitted changes");
      expect(fs.existsSync(runtimeDir)).toBe(true);
      expect(readDevInstanceMarker(tempWorktree, "dirty-test")).not.toBeNull();

      // Stop with force should succeed and delete runtimeDir
      const forced = await stopDevInstance(marker, { force: true });
      expect(forced.success).toBe(true);
      expect(fs.existsSync(runtimeDir)).toBe(false);
      expect(readDevInstanceMarker(tempWorktree, "dirty-test")).toBeNull();
    });

    it("preserves runtime directory when --keep is passed", async () => {
      const { execSync } = await import("node:child_process");
      execSync("git init && git config user.email 'test@test.com' && git config user.name 'Test'", {
        cwd: tempWorktree,
        stdio: "ignore",
      });
      fs.writeFileSync(path.join(tempWorktree, ".gitignore"), "/.basalt/\n");
      fs.writeFileSync(path.join(tempWorktree, "file.txt"), "clean");
      execSync("git add .gitignore file.txt && git commit -m 'init'", { cwd: tempWorktree, stdio: "ignore" });

      const runtimeDir = path.join(tempWorktree, "runtime-keep");
      fs.mkdirSync(runtimeDir, { recursive: true });

      const marker: DevInstanceMarker = {
        id: "keep-test",
        pgid: -9999999,
        wrapperPid: 9999999,
        cdpPort: 9281,
        vitePort: 1481,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir,
        artifactDir: path.join(tempWorktree, "artifacts"),
        startedAt: new Date().toISOString(),
      };
      writeDevInstanceMarker(marker);

      const res = await stopDevInstance(marker, { keep: true });
      expect(res.success).toBe(true);
      expect(fs.existsSync(runtimeDir)).toBe(true);
      expect(readDevInstanceMarker(tempWorktree, "keep-test")).toBeNull();
    });
  });

  describe("agent readiness helpers", () => {
    it("defaults the readiness budget to 180s and honors the env override", () => {
      expect(resolveReadyTimeoutMs(undefined)).toBe(180_000);
      expect(resolveReadyTimeoutMs("45000")).toBe(45_000);
      expect(resolveReadyTimeoutMs("5000")).toBe(5_000);
    });

    it("falls back to the default for invalid budgets", () => {
      expect(resolveReadyTimeoutMs("not-a-number")).toBe(180_000);
      expect(resolveReadyTimeoutMs("0")).toBe(180_000);
      expect(resolveReadyTimeoutMs("-100")).toBe(180_000);
      expect(resolveReadyTimeoutMs("")).toBe(180_000);
    });

    it("treats only a present registry as ready", () => {
      expect(isRegistryReady({ state: "present" })).toBe(true);
      expect(isRegistryReady({ state: "absent" })).toBe(false);
      expect(isRegistryReady({ state: "error" })).toBe(false);
    });

    it("sees the instance marker already on disk at the first readiness probe", async () => {
      const marker: DevInstanceMarker = {
        id: "warming-inst",
        pgid: -process.pid,
        wrapperPid: process.pid,
        cdpPort: 9290,
        vitePort: 1490,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir: "/tmp/runtime",
        artifactDir: "/tmp/artifacts",
        startedAt: new Date().toISOString(),
      };
      // The launch path writes the marker before the readiness wait; the
      // probe records whether the marker was already discoverable then.
      writeDevInstanceMarker(marker);
      const markerSeenAtProbe: boolean[] = [];
      const outcome = await waitForInstanceReady({
        timeoutMs: 5_000,
        pollMs: 5,
        isAlive: () => true,
        probeReady: async () => {
          markerSeenAtProbe.push(
            readDevInstanceMarker(tempWorktree, "warming-inst") !== null,
          );
          return true;
        },
      });
      expect(outcome).toBe("ready");
      expect(markerSeenAtProbe).toEqual([true]);
    });

    it("reports timeout when readiness never arrives and exited when the launcher dies", async () => {
      const timedOut = await waitForInstanceReady({
        timeoutMs: 40,
        pollMs: 5,
        isAlive: () => true,
        probeReady: async () => false,
      });
      expect(timedOut).toBe("timeout");

      let probes = 0;
      const exited = await waitForInstanceReady({
        timeoutMs: 5_000,
        pollMs: 5,
        isAlive: () => false,
        probeReady: async () => {
          probes += 1;
          return true;
        },
      });
      expect(exited).toBe("exited");
      expect(probes).toBe(0);
    });
  });

  describe("agentPortResolutionLines (doctor source reporting)", () => {
    const baseMarker: DevInstanceMarker = {
      id: "doc-inst",
      pgid: -4241,
      wrapperPid: 4241,
      electronPid: 4242,
      cdpPort: 9244,
      vitePort: 1444,
      worktree: tempWorktree,
      sourceVault: null,
      vaultCopy: null,
      runtimeDir: "/tmp/runtime",
      artifactDir: "/tmp/artifacts",
      startedAt: new Date().toISOString(),
    };

    it("names the marker instance with its port and electron pid", () => {
      const lines = agentPortResolutionLines({
        port: 9244,
        marker: baseMarker,
        worktree: tempWorktree,
        defaultPort: 9222,
      });
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('marker instance "doc-inst"');
      expect(lines[0]).toContain("port 9244");
      expect(lines[0]).toContain("pid 4242");
    });

    it("falls back to the wrapper pid when no electron pid is known yet", () => {
      const lines = agentPortResolutionLines({
        port: 9244,
        marker: { ...baseMarker, electronPid: undefined },
        worktree: tempWorktree,
        defaultPort: 9222,
      });
      expect(lines[0]).toContain("pid 4241");
    });

    it("reports the default-port fallback and the checked marker path when no marker resolves", () => {
      const lines = agentPortResolutionLines({
        port: 9222,
        marker: null,
        worktree: tempWorktree,
        defaultPort: 9222,
      });
      expect(lines[0]).toContain("default port 9222 fallback");
      expect(lines[0]).toContain("no marker instance resolved");
      expect(lines[1]).toContain("checked");
      expect(lines[1]).toContain(path.join(tempWorktree, ".basalt", "instances"));
      expect(lines[1]).toContain("none resolved");
    });

    it("names the checked marker file for an explicit instance id", () => {
      const lines = agentPortResolutionLines({
        port: 9222,
        marker: null,
        worktree: tempWorktree,
        explicitInstanceId: "missing-inst",
        defaultPort: 9222,
      });
      expect(lines[1]).toContain(
        getDevInstanceMarkerPath(tempWorktree, "missing-inst"),
      );
    });

    it("reports explicit --port and env sources ahead of the marker", () => {
      expect(
        agentPortResolutionLines({
          port: 9999,
          explicitPort: 9999,
          marker: baseMarker,
          worktree: tempWorktree,
          defaultPort: 9222,
        })[0],
      ).toContain("explicit --port 9999");
      expect(
        agentPortResolutionLines({
          port: 9333,
          envPort: 9333,
          marker: baseMarker,
          worktree: tempWorktree,
          defaultPort: 9222,
        })[0],
      ).toContain("BASALT_CDP_PORT env (9333)");
    });
  });
  describe("resolveArtifactPath", () => {
    it("returns scoped path in artifactDir when an instance is active", () => {
      const marker: DevInstanceMarker = {
        id: "active-artifact-inst",
        pgid: -process.pid,
        wrapperPid: process.pid,
        cdpPort: 9289,
        vitePort: 1489,
        worktree: tempWorktree,
        sourceVault: null,
        vaultCopy: null,
        runtimeDir: path.join(tempWorktree, "runtime"),
        artifactDir: path.join(tempWorktree, ".basalt", "artifacts", "active-artifact-inst"),
        startedAt: new Date().toISOString(),
      };
      writeDevInstanceMarker(marker);

      const resolved = resolveArtifactPath("corner.png", tempWorktree);
      expect(resolved).toBe(path.join(tempWorktree, ".basalt", "artifacts", "active-artifact-inst", "corner.png"));

      const resolvedSub = resolveArtifactPath("sub/dir/recording.mp4", tempWorktree);
      expect(resolvedSub).toBe(path.join(tempWorktree, ".basalt", "artifacts", "active-artifact-inst", "sub/dir/recording.mp4"));
    });

    it("falls back to /tmp/basalt-* path when no instance is active", () => {
      const resolved = resolveArtifactPath("corner.png", tempWorktree);
      expect(resolved).toBe(path.join("/tmp", "basalt-corner.png"));

      const resolvedPrefixed = resolveArtifactPath("basalt-corner.png", tempWorktree);
      expect(resolvedPrefixed).toBe(path.join("/tmp", "basalt-corner.png"));
    });
  });
});
