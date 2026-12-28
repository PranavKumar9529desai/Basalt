#!/usr/bin/env bun
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { arg, flag } from "./args";
import { connect } from "./cdp";
import {
  readRuntimeMarker,
  removeRuntimeMarker,
  type BasaltRuntimeMarker,
  isPidAlive,
  isRegistryReady,
  resolveReadyTimeoutMs,
  waitForInstanceReady,
} from "./runtime";
import { waitForRegistry } from "./session";
import {
  copyVaultReflink,
  type DevInstanceMarker,
  findWorktreeRoot,
  getArtifactsDir,
  getBaseDevRuntimeDir,
  getAvailablePort,
  getDevInstanceLogPath,
  getDevInstanceMarkerPath,
  isPortAvailable,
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

/** Chromium V8 switch applied by Electron main before `app.whenReady()`.
 *  Agent dev instances are automated tooling, so GC stays available to the
 *  suite's quiescence step without touching packaged builds. */
const BENCH_V8_FLAGS = "--js-flags=--expose-gc";

/** Hyprland launches stay on a silent workspace, never stealing user focus. */
export const HYPRLAND_SILENT_WORKSPACE = "2 silent";

/** Strip harness-injected Electron switches before spawning any Electron tree. */
export function sanitizeElectronEnv(
  source: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...source };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

export function shouldUseHyprlandSilent(env: NodeJS.ProcessEnv = process.env): boolean {
  return process.platform === "linux" && Boolean(env.HYPRLAND_INSTANCE_SIGNATURE);
}

/** `hyprctl eval ...` arguments that place the command silently off-focus. */
export function hyprlandSilentEvalArgs(
  command: string,
  workspace: string = HYPRLAND_SILENT_WORKSPACE,
): string[] {
  return [
    "eval",
    `hl.exec_cmd(${JSON.stringify(command)}, { workspace = ${JSON.stringify(workspace)} })`,
  ];
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function buildHyprlandShellCommand(options: {
  worktree: string;
  logFile: string;
  pidFile: string;
  env: NodeJS.ProcessEnv;
}): string {
  const baseKeys = new Set([
    "PATH",
    "HOME",
    "USER",
    "SHELL",
    "DISPLAY",
    "WAYLAND_DISPLAY",
    "XDG_RUNTIME_DIR",
    "XDG_SESSION_TYPE",
    "DBUS_SESSION_BUS_ADDRESS",
  ]);
  const assignments: string[] = [];
  for (const [key, value] of Object.entries(options.env)) {
    if (value === undefined || key === "ELECTRON_RUN_AS_NODE") continue;
    if (baseKeys.has(key) || options.env[key] !== process.env[key]) {
      assignments.push(`${key}=${value}`);
    }
  }
  const command = [
    "env",
    "-u",
    "ELECTRON_RUN_AS_NODE",
    ...assignments,
    "node",
    "scripts/build/dev-electron.mjs",
  ];
  return (
    `echo $$ > ${shellQuote(options.pidFile)} && ` +
    `cd ${shellQuote(options.worktree)} && ` +
    `exec ${command.map(shellQuote).join(" ")} >> ${shellQuote(options.logFile)} 2>&1`
  );
}

function launchDetachedViaHyprland(options: {
  worktree: string;
  logFile: string;
  env: NodeJS.ProcessEnv;
}): number | null {
  const pidFile = path.join(
    os.tmpdir(),
    `basalt-agent-dev-${process.pid}-${Date.now()}.pid`,
  );
  fs.rmSync(pidFile, { force: true });
  const shell = buildHyprlandShellCommand({
    worktree: options.worktree,
    logFile: options.logFile,
    pidFile,
    env: options.env,
  });
  const result = spawnSync(
    "hyprctl",
    hyprlandSilentEvalArgs(`bash -lc ${shellQuote(shell)}`),
    {
      env: sanitizeElectronEnv(process.env),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5_000,
    },
  );
  if (result.status !== 0) return null;
  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(pidFile)) {
      const raw = fs.readFileSync(pidFile, "utf8").trim();
      const pid = Number(raw);
      if (Number.isInteger(pid) && pid > 0) {
        fs.rmSync(pidFile, { force: true });
        return pid;
      }
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  fs.rmSync(pidFile, { force: true });
  return null;
}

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

async function stopOrphanRuntime(
  userDataDir: string,
  runtime: BasaltRuntimeMarker,
): Promise<void> {
  if (isPidAlive(runtime.pid)) {
    try {
      process.kill(runtime.pid, "SIGTERM");
    } catch {
      // Ignore
    }
    const deadline = Date.now() + 3_000;
    while (Date.now() < deadline) {
      if (!isPidAlive(runtime.pid)) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    if (isPidAlive(runtime.pid)) {
      try {
        process.kill(runtime.pid, "SIGKILL");
      } catch {
        // Ignore
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  removeRuntimeMarker(userDataDir, runtime.pid);
  const portDeadline = Date.now() + 2_000;
  while (Date.now() < portDeadline) {
    const cdpFree = !runtime.cdpPort || (await isPortAvailable(runtime.cdpPort));
    const viteFree = !runtime.vitePort || (await isPortAvailable(runtime.vitePort));
    if (cdpFree && viteFree) break;
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function startDevInstance(): Promise<void> {
  const worktree = findWorktreeRoot(arg("worktree"));
  const slug =
    path.basename(worktree).toLowerCase().replace(/[^a-z0-9]/g, "-").replace(/-+/g, "-") ||
    "basalt";
  const instanceId = arg("id") ?? arg("instance") ?? slug;
  const replace = flag("replace");

  // Check collision
  const existing = readDevInstanceMarker(worktree, instanceId);
  if (existing) {
    const isAlive =
      (existing.electronPid && isPidAlive(existing.electronPid)) ||
      (existing.wrapperPid && isPidAlive(existing.wrapperPid)) ||
      (existing.pgid && isPidAlive(Math.abs(existing.pgid)));
    if (isAlive) {
      if (replace) {
        console.log(`[agent:dev] Replacing active dev instance "${instanceId}"...`);
        const stopRes = await stopDevInstance(existing, { force: true, keep: flag("keep") });
        if (!stopRes.success) {
          console.error(`[agent:dev] Error replacing "${instanceId}": ${stopRes.error}`);
          process.exit(1);
        }
      } else {
        console.error(
          `[agent:dev] Error: Dev instance "${instanceId}" is already active in ${worktree}. ` +
            `Use --replace to recycle it, --id for a distinct instance, or --stop --id ${instanceId}.`,
        );
        process.exit(1);
      }
    } else {
      // Clean up stale marker
      removeDevInstanceMarker(worktree, instanceId);
    }
  }

  // Setup directories early to catch unmarked processes holding userDataDir
  const runtimeDir = getBaseDevRuntimeDir(instanceId);
  const userDataDir = path.join(runtimeDir, "user-data");
  const activeRuntime = readRuntimeMarker(userDataDir);
  if (activeRuntime && isPidAlive(activeRuntime.pid)) {
    if (replace) {
      console.log(
        `[agent:dev] Stopping unmarked process (PID ${activeRuntime.pid}, mode ${activeRuntime.mode}) holding ${userDataDir}...`,
      );
      await stopOrphanRuntime(userDataDir, activeRuntime);
    } else {
      console.error(
        `[agent:dev] Error: Active process PID ${activeRuntime.pid} (mode ${activeRuntime.mode}) holds ${userDataDir}. ` +
          `Run "bun run agent:dev --replace" to recycle it.`,
      );
      process.exit(1);
    }
  }

  // Allocate ports
  const vitePort = await getAvailablePort(1425);
  let cdpPort = await getAvailablePort(9222);
  if (cdpPort === vitePort) {
    cdpPort = await getAvailablePort();
  }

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

  const env: NodeJS.ProcessEnv = sanitizeElectronEnv({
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
  });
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
  let wrapperPid: number | null = null;
  if (shouldUseHyprlandSilent(env)) {
    wrapperPid = launchDetachedViaHyprland({ worktree, logFile, env });
  }
  if (wrapperPid === null) {
    // Non-Hyprland fallback keeps normal detached process-group semantics.
    // On Hyprland the process is placed on a silent workspace via hyprctl
    // eval (`hl.exec_cmd(..., { workspace: "2 silent" })`), never through
    // focus-stealing `hyprctl dispatch workspace/focus` commands.
    const outFd = fs.openSync(logFile, "a");
    const child = spawn("node", ["scripts/build/dev-electron.mjs"], {
      cwd: worktree,
      env,
      detached: true,
      stdio: ["ignore", outFd, outFd],
    });
    wrapperPid = child.pid!;
    child.unref();
  }

  // Register before the readiness wait so the instance is discoverable while
  // it warms up (and still discoverable if readiness fails). The electron pid
  // joins the marker once the runtime marker appears.
  const wrapperPidValue = wrapperPid!;
  const marker: DevInstanceMarker = {
    id: instanceId,
    pgid: -wrapperPidValue,
    wrapperPid: wrapperPidValue,
    electronPid: undefined,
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
  const markerPath = getDevInstanceMarkerPath(worktree, instanceId);

  const timeoutMs = resolveReadyTimeoutMs(process.env.BASALT_AGENT_READY_TIMEOUT_MS);
  console.log(
    `[agent:dev] Waiting for instance "${instanceId}" registry readiness on CDP port ${cdpPort} ` +
      `(budget ${Math.round(timeoutMs / 1000)}s; registered at ${markerPath})...`,
  );

  const refreshElectronPid = (): void => {
    const electronPid = readRuntimeMarker(userDataDir)?.pid;
    if (electronPid && electronPid !== marker.electronPid) {
      marker.electronPid = electronPid;
      writeDevInstanceMarker(marker);
    }
  };

  const outcome = await waitForInstanceReady({
    timeoutMs,
    isAlive: () => isPidAlive(wrapperPidValue),
    onPoll: refreshElectronPid,
    probeReady: async () => {
      const cdp = await connect({ port: cdpPort, waitMs: 500 });
      try {
        return isRegistryReady(await waitForRegistry(cdp, 2000));
      } finally {
        cdp.close();
      }
    },
  });
  refreshElectronPid();

  if (outcome !== "ready") {
    if (outcome === "exited") {
      console.error(
        `[agent:dev] Dev launcher for instance "${instanceId}" exited before readiness.`,
      );
    } else {
      console.error(
        `[agent:dev] Timed out after ${Math.round(timeoutMs / 1000)}s waiting for instance "${instanceId}" registry readiness ` +
          `(override with BASALT_AGENT_READY_TIMEOUT_MS).`,
      );
    }
    console.error(
      `[agent:dev] Instance marker left in place at ${markerPath} so the half-started instance stays discoverable. ` +
        `Recycle it with: bun run agent:dev --replace — or stop it with: bun run agent:stop -- --force`,
    );
    printTail(logFile);
    process.exit(1);
  }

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
  const explicitId = arg("id") ?? arg("instance");
  const resolution = resolveActiveInstance(worktree, explicitId);
  const force = flag("force");
  if (!resolution.marker) {
    const slug =
      path.basename(worktree).toLowerCase().replace(/[^a-z0-9]/g, "-").replace(/-+/g, "-") ||
      "basalt";
    const fallbackId = explicitId ?? slug;
    const fallbackUserData = path.join(getBaseDevRuntimeDir(fallbackId), "user-data");
    const orphan = readRuntimeMarker(fallbackUserData);
    if (orphan && isPidAlive(orphan.pid)) {
      if (force) {
        console.log(`[agent:dev] Stopping unmarked runtime PID ${orphan.pid} (${fallbackId})...`);
        await stopOrphanRuntime(fallbackUserData, orphan);
        console.log(`[agent:dev] Stopped unmarked runtime PID ${orphan.pid}.`);
        return;
      }
      console.error(
        `[agent:dev] Error: Unmarked runtime PID ${orphan.pid} (mode ${orphan.mode}) is running for "${fallbackId}". ` +
          `Pass --stop --force or --replace to stop it.`,
      );
      process.exit(1);
    }
    console.error(
      `[agent:dev] Error: ${resolution.error ?? `No active dev instance found in ${worktree}.`}`,
    );
    process.exit(1);
  }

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

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  main().catch((err) => {
    console.error("[agent:dev] Fatal error:", err);
    process.exit(1);
  });
}
