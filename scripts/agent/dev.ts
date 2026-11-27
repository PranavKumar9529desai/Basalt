#!/usr/bin/env bun
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { arg, flag } from "./args";
import { connect } from "./cdp";
import { readRuntimeMarker } from "./runtime";
import { waitForRegistry } from "./session";
import {
  copyVaultReflink,
  type DevInstanceMarker,
  findWorktreeRoot,
  getArtifactsDir,
  getBaseDevRuntimeDir,
  getAvailablePort,
  getDevInstanceLogPath,
  readDevInstanceMarker,
  removeDevInstanceMarker,
  resolveDefaultSourceVault,
  writeDevInstanceMarker,
  writePrivateConfig,
  stopDevInstance,
  pruneDevInstances,
  listActiveDevInstances,
  listAllDevRuntimeDirs,
  resolveActiveInstance,
} from "./instance";
import { isPidAlive } from "./runtime";

/** Chromium V8 switch applied by Electron main before `app.whenReady()`.
 *  Agent dev instances are automated tooling, so GC stays available to the
 *  suite's quiescence step without touching packaged builds. */
const BENCH_V8_FLAGS = "--js-flags=--expose-gc";

function printTail(filePath: string, lineCount = 30): void {
  try {
    if (!fs.existsSync(filePath)) return;
    const lines = fs.readFileSync(filePath, "utf-8").trim().split("\n");
    const tail = lines.slice(-lineCount);
    console.error(`\n--- Log tail (${filePath}) ---`);
    console.error(tail.join("\n"));
    console.error(`--- End of log ---\n`);
  } catch {
    // Ignore read errors
  }
}

async function startDevInstance(): Promise<void> {
  const worktree = findWorktreeRoot(arg("worktree"));
  const slug =
    path.basename(worktree).toLowerCase().replace(/[^a-z0-9]/g, "-").replace(/-+/g, "-") ||
    "basalt";
  const instanceId = arg("id") ?? slug;

  // Check collision
  const existing = readDevInstanceMarker(worktree, instanceId);
  if (existing) {
    const isAlive =
      (existing.electronPid && isPidAlive(existing.electronPid)) ||
      (existing.wrapperPid && isPidAlive(existing.wrapperPid)) ||
      (existing.pgid && isPidAlive(Math.abs(existing.pgid)));
    if (isAlive) {
      console.error(
        `[agent:dev] Error: Dev instance "${instanceId}" is already active in ${worktree}. ` +
          `Use --id to start a distinct instance or stop the existing one with: bun run agent:dev --stop --id ${instanceId}`,
      );
      process.exit(1);
    }
    // Clean up stale marker
    removeDevInstanceMarker(worktree, instanceId);
  }

  // Allocate ports
  const vitePort = await getAvailablePort(1425);
  let cdpPort = await getAvailablePort(9222);
  if (cdpPort === vitePort) {
    cdpPort = await getAvailablePort();
  }

  // Setup directories
  const runtimeDir = getBaseDevRuntimeDir(instanceId);
  const userDataDir = path.join(runtimeDir, "user-data");
  const dataDir = path.join(runtimeDir, "data");
  const configDir = path.join(runtimeDir, "config");
  const cacheDir = path.join(runtimeDir, "cache");
  const viteCacheDir = path.join(runtimeDir, "vite-cache");
  const vaultDir = path.join(runtimeDir, "vault");
  const artifactDir = getArtifactsDir(worktree, instanceId);

  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.mkdirSync(viteCacheDir, { recursive: true });
  fs.mkdirSync(artifactDir, { recursive: true });

  const emptyVault = flag("empty-vault");
  let sourceVault: string | null = null;
  if (!emptyVault) {
    sourceVault = arg("source-vault") ?? resolveDefaultSourceVault();
    if (sourceVault && fs.existsSync(sourceVault)) {
      console.log(`[agent:dev] Copying vault from ${sourceVault} to ${vaultDir} (reflink)...`);
      try {
        await copyVaultReflink(sourceVault, vaultDir);
      } catch (err) {
        console.warn(`[agent:dev] Reflink copy failed, creating empty vault:`, err);
        fs.mkdirSync(vaultDir, { recursive: true });
      }
    } else {
      fs.mkdirSync(vaultDir, { recursive: true });
    }
  } else {
    fs.mkdirSync(vaultDir, { recursive: true });
  }

  writePrivateConfig(dataDir, vaultDir);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PORT: String(vitePort),
    BASALT_CDP_PORT: String(cdpPort),
    BASALT_STRICT_NEW_VITE: "1",
    BASALT_DEV_INSTANCE_ID: instanceId,
    BASALT_DEV_MODE: "1",
    BASALT_AGENT_MODE: "1",
    BASALT_LAUNCH_MODE: "agent",
    BASALT_USER_DATA_DIR: userDataDir,
    BASALT_VITE_CACHE_DIR: viteCacheDir,
    BASALT_V8_FLAGS: BENCH_V8_FLAGS,
    XDG_CONFIG_HOME: configDir,
    XDG_DATA_HOME: dataDir,
    XDG_CACHE_HOME: cacheDir,
    ...(process.env.WAYLAND_DISPLAY && !process.env.ELECTRON_OZONE_PLATFORM_HINT
      ? { ELECTRON_OZONE_PLATFORM_HINT: "auto" }
      : {}),
  };
  delete env.ELECTRON_RUN_AS_NODE;

  const logFile = getDevInstanceLogPath(worktree, instanceId);

  if (flag("foreground")) {
    console.log(`[agent:dev] Starting instance "${instanceId}" in foreground...`);
    const child = spawn("node", ["scripts/build/dev-electron.mjs"], {
      cwd: worktree,
      env,
      stdio: "inherit",
    });
    child.on("exit", (code) => {
      process.exit(code ?? 0);
    });
    return;
  }

  // Detached mode
  console.log(`[agent:dev] Launching detached dev instance "${instanceId}"...`);
  console.log(`[agent:dev] Logging to ${logFile}`);

  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const outFd = fs.openSync(logFile, "a");

  const child = spawn("node", ["scripts/build/dev-electron.mjs"], {
    cwd: worktree,
    env,
    detached: true,
    stdio: ["ignore", outFd, outFd],
  });

  const wrapperPid = child.pid!;
  child.unref();

  // Wait for instance to become ready
  console.log(`[agent:dev] Waiting for Vite (port ${vitePort}) and CDP (port ${cdpPort}) readiness...`);
  const timeoutMs = 60_000;
  const start = Date.now();
  let cdpConnected = false;

  while (Date.now() - start < timeoutMs) {
    if (!isPidAlive(wrapperPid)) {
      console.error(`[agent:dev] Dev launcher process exited prematurely.`);
      printTail(logFile);
      process.exit(1);
    }

    try {
      const cdp = await connect({ port: cdpPort, waitMs: 500 });
      try {
        const reg = await waitForRegistry(cdp, 2000);
        if (reg.state === "present") {
          cdpConnected = true;
          cdp.close();
          break;
        }
      } finally {
        cdp.close();
      }
    } catch {
      // Keep waiting
    }

    await new Promise((r) => setTimeout(r, 500));
  }

  if (!cdpConnected) {
    console.error(`[agent:dev] Timed out waiting for instance "${instanceId}" readiness.`);
    printTail(logFile);
    process.exit(1);
  }

  const runtimeMarker = readRuntimeMarker(userDataDir);
  const electronPid = runtimeMarker?.pid;

  const marker: DevInstanceMarker = {
    id: instanceId,
    pgid: -wrapperPid,
    wrapperPid,
    electronPid,
    vitePid: undefined,
    cdpPort,
    vitePort,
    worktree,
    sourceVault: emptyVault ? null : sourceVault,
    vaultCopy: vaultDir,
    runtimeDir,
    artifactDir,
    startedAt: new Date().toISOString(),
  };

  writeDevInstanceMarker(marker);

  console.log(`\n[agent:dev] Dev instance "${instanceId}" ready!`);
  console.log(`  ID:          ${instanceId}`);
  console.log(`  CDP Port:    ${cdpPort}`);
  console.log(`  Vite Port:   ${vitePort}`);
  console.log(`  Worktree:    ${worktree}`);
  console.log(`  Vault Copy:  ${vaultDir}`);
  console.log(`  Runtime Dir: ${runtimeDir}`);
  console.log(`  Artifacts:   ${artifactDir}`);
  console.log(`  Logs:        ${logFile}\n`);
}

async function handleStop(): Promise<void> {
  const worktree = findWorktreeRoot(arg("worktree"));
  const explicitId = arg("id");
  const resolution = resolveActiveInstance(worktree, explicitId);
  if (!resolution.marker) {
    console.error(
      `[agent:dev] Error: ${resolution.error ?? `No active dev instance found in ${worktree}.`}`,
    );
    process.exit(1);
  }

  const force = flag("force");
  const keep = flag("keep");

  console.log(`[agent:dev] Stopping dev instance "${resolution.marker.id}"...`);
  const result = await stopDevInstance(resolution.marker, { force, keep });
  if (!result.success) {
    console.error(`[agent:dev] Error: ${result.error}`);
    process.exit(1);
  }
  console.log(`[agent:dev] Dev instance "${resolution.marker.id}" stopped successfully.`);
}

async function handleStatus(): Promise<void> {
  const worktree = findWorktreeRoot(arg("worktree"));
  const { active, stale } = listActiveDevInstances(worktree);
  console.log(`\n=== Dev Instances in ${worktree} ===\n`);
  if (active.length === 0 && stale.length === 0) {
    console.log("No dev instances registered.");
  }
  for (const inst of active) {
    console.log(`● ${inst.id} [ACTIVE]`);
    console.log(`  Wrapper PID:  ${inst.wrapperPid} (alive)`);
    console.log(`  Electron PID: ${inst.electronPid ?? "unknown"}`);
    console.log(`  CDP Port:     ${inst.cdpPort}`);
    console.log(`  Vite Port:    ${inst.vitePort}`);
    console.log(`  Vault Copy:   ${inst.vaultCopy}`);
    console.log(`  Runtime Dir:  ${inst.runtimeDir}`);
    console.log(`  Started At:   ${inst.startedAt}\n`);
  }
  for (const inst of stale) {
    console.log(`○ ${inst.id} [STALE - PID dead]`);
    console.log(`  CDP Port:     ${inst.cdpPort}`);
    console.log(`  Runtime Dir:  ${inst.runtimeDir}\n`);
  }

  const orphanedRuntimes = listAllDevRuntimeDirs().filter((dir) => {
    return !active.some((a) => path.resolve(a.runtimeDir) === path.resolve(dir));
  });
  if (orphanedRuntimes.length > 0) {
    console.log(`=== Orphaned Runtime Dirs (${orphanedRuntimes.length}) ===`);
    for (const o of orphanedRuntimes) {
      console.log(`  ${o}`);
    }
    console.log(`Run "bun run agent:dev --prune" to clean orphaned directories.\n`);
  }
}

async function handlePrune(): Promise<void> {
  const worktree = findWorktreeRoot(arg("worktree"));
  console.log(`[agent:dev] Pruning stale markers and orphaned runtime directories...`);
  const { cleanedMarkers, cleanedRuntimes } = await pruneDevInstances(worktree);
  console.log(
    `Cleaned ${cleanedMarkers.length} stale marker(s): ${cleanedMarkers.join(", ") || "none"}`,
  );
  console.log(
    `Cleaned ${cleanedRuntimes.length} orphaned runtime dir(s): ${cleanedRuntimes.join(", ") || "none"}`,
  );
}

async function main(): Promise<void> {
  if (flag("stop")) {
    await handleStop();
    return;
  }
  if (flag("status") || flag("list")) {
    await handleStatus();
    return;
  }
  if (flag("prune")) {
    await handlePrune();
    return;
  }
  await startDevInstance();
}

main().catch((err) => {
  console.error("[agent:dev] Fatal error:", err);
  process.exit(1);
});
