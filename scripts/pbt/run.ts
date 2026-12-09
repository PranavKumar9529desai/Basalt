#!/usr/bin/env bun
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  findWorktreeRoot,
  readDevInstanceMarker,
  resolveDefaultSourceVault,
} from "../agent/instance";
import { openSession } from "../agent/session";
import {
  applyReachGate,
  countActions,
  exitCodeForVerdict,
  fixtureFiles,
  fixtureHash,
  parseRunArgs,
  parseViolatedProperties,
  traceReach,
  verdictForExit,
  type PbtVerdict,
} from "./run-lib";

/** Evidence bundle for one run; written even when the run dies early. */
interface RunSummary {
  suite: string;
  spec: string;
  instanceId: string;
  worktree: string;
  gitSha: string;
  bombadilVersion: string;
  fixtureHash: string | null;
  fixtureFiles: string[];
  vaultMode: string;
  sourceVault: string | null;
  vitePort: number | null;
  cdpPort: number | null;
  launchAttempts: number;
  prebuilt: boolean;
  startedAt: string;
  durationMs: number;
  bombadilExitCode: number | null;
  verdict: PbtVerdict;
  violatedProperties: string[];
  actionsLogged: number;
  traceStates: number;
  mirrorStates: number;
  sawNote: boolean;
  loadedNote: boolean;
  maxLines: number;
  windowMode: string;
  tracePath: string;
  shrinkAttempted: boolean;
  teardownOk: boolean;
  error: string | null;
}

let activeChild: ChildProcess | null = null;

function killGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    if (child.pid) process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // Already gone.
    }
  }
}

function spawnToLog(
  command: string,
  args: string[],
  cwd: string,
  logFd: number,
  timeoutMs?: number,
): Promise<number | null> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", logFd, logFd],
      detached: true,
    });
    activeChild = child;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    if (timeoutMs) {
      timer = setTimeout(() => {
        killGroup(child, "SIGTERM");
        killTimer = setTimeout(() => killGroup(child, "SIGKILL"), 5_000);
        killTimer.unref?.();
      }, timeoutMs);
    }
    child.on("error", () => resolve(null));
    child.on("exit", (code) => {
      if (timer) clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      if (activeChild === child) activeChild = null;
      resolve(code);
    });
  });
}

function timeLimitMs(value: string): number {
  const match = /^([0-9]+)([smhd])$/.exec(value.trim());
  if (!match) return 120_000;
  const multipliers: Record<string, number> = {
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return Number(match[1]) * (multipliers[match[2]] ?? 1_000);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function gitSha(worktree: string): string {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd: worktree });
  return result.status === 0 ? result.stdout.toString().trim() : "unknown";
}

function bombadilVersion(worktree: string): string {
  const bin = path.join(worktree, "node_modules/.bin/bombadil");
  const result = spawnSync(bin, ["--version"], { cwd: worktree, timeout: 10_000 });
  return result.status === 0 ? result.stdout.toString().trim().split("\n")[0] : "unknown";
}

async function main(): Promise<void> {
  const options = parseRunArgs(process.argv.slice(2));
  // A default id would adopt (then force-stop) a pre-existing interactive
  // instance of the same name. Unique per run unless the caller chose one.
  const argv = process.argv.slice(2);
  const explicitInstance = argv.some(
    (entry) =>
      entry === "--instance" ||
      entry.startsWith("--instance=") ||
      entry === "--id" ||
      entry.startsWith("--id="),
  );
  if (!explicitInstance) {
    options.instance = `${options.instance}-${Date.now().toString(36)}`;
  }
  const worktree = findWorktreeRoot();
  const startedAt = new Date();
  const suite = path.basename(options.spec).replace(/\.ts$/, "");
  const runId = `${startedAt.toISOString().replace(/[:.]/g, "-")}-${suite}`;
  const runDir = path.join(worktree, "scripts/pbt/runs", runId);
  fs.mkdirSync(runDir, { recursive: true });
  const tracePath = path.join(runDir, "trace");
  const bombadilLogPath = path.join(runDir, "bombadil.log");
  const launchLogPath = path.join(runDir, "launch.log");

  const files = fixtureFiles();
  const summary: RunSummary = {
    suite,
    spec: options.spec,
    instanceId: options.instance,
    worktree,
    gitSha: gitSha(worktree),
    bombadilVersion: bombadilVersion(worktree),
    fixtureHash: options.fixture ? fixtureHash(files) : null,
    fixtureFiles: options.fixture ? files.map((file) => file.path) : [],
    vaultMode: options.fixture ? "fixture" : "copy",
    sourceVault: null,
    vitePort: null,
    cdpPort: null,
    launchAttempts: 0,
    prebuilt: false,
    startedAt: startedAt.toISOString(),
    durationMs: 0,
    bombadilExitCode: null,
    verdict: "infra",
    violatedProperties: [],
    actionsLogged: 0,
    traceStates: 0,
    mirrorStates: 0,
    sawNote: false,
    loadedNote: false,
    maxLines: 0,
    windowMode: "default",
    tracePath,
    shrinkAttempted: false,
    teardownOk: false,
    error: null,
  };

  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "basalt-pbt-fixture-"));
  const devScript = path.join(worktree, "scripts/agent/dev.ts");
  const bombadilBin = path.join(worktree, "node_modules/.bin/bombadil");
  const specPath = path.resolve(worktree, options.spec);
  let launchedByUs = false;
  let summaryWritten = false;
  const writeSummary = (): void => {
    if (summaryWritten) return;
    summaryWritten = true;
    fs.writeFileSync(
      path.join(runDir, "summary.json"),
      `${JSON.stringify(summary, null, 2)}\n`,
      "utf-8",
    );
  };
  const stopInstance = (): void => {
    const stopped = spawnSync(
      "bun",
      [devScript, "--stop", "--id", options.instance, "--force"],
      { cwd: worktree },
    );
    summary.teardownOk = stopped.status === 0;
  };
  const onSignal = (): void => {
    summary.verdict = summary.bombadilExitCode === 2 ? "violation" : "infra";
    summary.error = summary.error ?? "terminated by signal";
    summary.durationMs = Date.now() - startedAt.getTime();
    if (activeChild) killGroup(activeChild, "SIGTERM");
    try {
      stopInstance();
    } catch {
      // Best effort; the summary records teardownOk.
    }
    try {
      writeSummary();
    } catch {
      // Exit code still communicates the outcome.
    }
    process.exit(1);
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  try {
    if (!options.fixture && !resolveDefaultSourceVault()) {
      throw new Error(
        "copy mode: no configured source vault resolved (configure a vault or pass --fixture)",
      );
    }
    if (options.fixture) {
      for (const file of files) {
        const target = path.join(fixtureDir, file.path);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, file.content, "utf-8");
      }
    }

    // dev-electron rebuilds host+addon on every launch, but its readiness
    // clock already runs during a cold (first-in-worktree) cargo build and
    // times out, leaving a detached wrapper behind. Warm the caches first;
    // incremental builds are seconds when nothing changed.
    const prebuildFd = fs.openSync(launchLogPath, "a");
    const addonCode = await spawnToLog(
      "bun",
      ["run", "build:addon:debug"],
      worktree,
      prebuildFd,
      900_000,
    );
    const hostCode =
      addonCode === 0
        ? await spawnToLog(
            "bun",
            ["run", "--cwd", "apps/desktop", "build:host"],
            worktree,
            prebuildFd,
            300_000,
          )
        : null;
    fs.closeSync(prebuildFd);
    summary.prebuilt = addonCode === 0 && hostCode === 0;
    if (!summary.prebuilt) {
      throw new Error(`prebuild failed (addon=${addonCode}, host=${hostCode}); see ${launchLogPath}`);
    }
    const launchFd = fs.openSync(launchLogPath, "a");
    let ready = false;
    for (let attempt = 1; attempt <= options.attempts && !ready; attempt += 1) {
      summary.launchAttempts = attempt;
      // Default: agent:dev reflink-copies the configured vault (the same
      // throwaway-copy mechanism interactive dev instances use). --fixture
      // swaps in the deterministic 3-file vault instead.
      const launchArgs = [devScript, "--id", options.instance];
      if (options.fixture) launchArgs.push("--source-vault", fixtureDir);
      const launchCode = await spawnToLog("bun", launchArgs, worktree, launchFd);
      const marker = readDevInstanceMarker(worktree, options.instance);
      // Exit 0 is required: a colliding pre-existing instance exits 1 and
      // its marker must never be adopted as this run's instance.
      if (launchCode === 0 && marker?.cdpPort && marker?.vitePort) {
        launchedByUs = true;
        summary.cdpPort = marker.cdpPort;
        summary.vitePort = marker.vitePort;
        summary.sourceVault = marker.sourceVault ?? null;
        ready = true;
      } else {
        spawnSync("bun", [devScript, "--stop", "--id", options.instance, "--force"], {
          cwd: worktree,
        });
        await sleep(2_000);
      }
    }
    fs.closeSync(launchFd);
    if (!ready) {
      throw new Error(
        `instance "${options.instance}" did not become ready after ${options.attempts} attempt(s); see ${launchLogPath}`,
      );
    }

    // Fixture must be visible to the running app before exploration starts;
    // an empty or wrong vault would make every law pass vacuously.
    const session = await openSession({ instance: options.instance });
    try {
      let visible = false;
      for (let attempt = 0; attempt < 5 && !visible; attempt += 1) {
        const found = await session.call<{ items?: { path?: unknown }[] }>("search", {
          query: "a",
          limit: 20,
        });
        visible = (found.items ?? []).some(
          (item) => typeof item.path === "string" && item.path.endsWith(".md"),
        );
        if (!visible && attempt < 4) await sleep(2_000);
      }
      if (!visible) {
        throw new Error(
          options.fixture
            ? "fixture vault not visible: search(a) returned no markdown notes"
            : "copied vault has no searchable markdown notes (check the configured source vault)",
        );
      }
      // The Electron window launches at its default size; maximize it when
      // the Browser domain is reachable on this session. Viewport emulation
      // overrides blank the editor paint in captures — never use them here.
      try {
        const win = await session.cdp.send<{ windowId: number }>(
          "Browser.getWindowForTarget",
          {},
        );
        await session.cdp.send("Browser.setWindowBounds", {
          windowId: win.windowId,
          bounds: { windowState: "maximized" },
        });
        summary.windowMode = "maximized";
      } catch {
        await session.cdp.send("Page.bringToFront").catch(() => undefined);
        summary.windowMode = "default";
      }
    } finally {
      session.close();
    }

    const bombadilFd = fs.openSync(bombadilLogPath, "w");
    const code = await spawnToLog(
      bombadilBin,
      [
        "browser",
        "test-external",
        "--remote-debugger",
        `http://127.0.0.1:${summary.cdpPort}`,
        "--time-limit",
        options.timeLimit,
        "--exit-on-violation",
        "--output-path",
        tracePath,
        "--output-path-overwrite",
        `http://127.0.0.1:${summary.vitePort}`,
        specPath,
      ],
      worktree,
      bombadilFd,
      timeLimitMs(options.timeLimit) + 30_000,
    );
    fs.closeSync(bombadilFd);
    summary.bombadilExitCode = code;
    summary.verdict = verdictForExit(code);
    // Post-processing must never mask Bombadil's verdict: failures here
    // downgrade a pass to infra but preserve a violation.
    try {
      const logText = fs.readFileSync(bombadilLogPath, "utf-8");
      summary.violatedProperties = parseViolatedProperties(logText);
      summary.actionsLogged = countActions(logText);
      const traceJsonlPath = path.join(tracePath, "trace.jsonl");
      const tracePresent = fs.existsSync(traceJsonlPath);
      const reach = tracePresent
        ? traceReach(fs.readFileSync(traceJsonlPath, "utf-8"))
        : { states: 0, mirrorStates: 0, maxProbes: 0, sawNote: false, maxLines: 0, loadedNote: false };
      summary.traceStates = reach.states;
      summary.mirrorStates = reach.mirrorStates;
      summary.sawNote = reach.sawNote;
      summary.loadedNote = reach.loadedNote;
      summary.maxLines = reach.maxLines;
      const gated = applyReachGate(summary.verdict, tracePresent, reach);
      summary.verdict = gated.verdict;
      if (gated.error) summary.error = gated.error;
    } catch (error) {
      if (summary.verdict === "pass") {
        summary.verdict = "infra";
        summary.error = `post-processing failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }

    // Shrink launches Bombadil's own Chromium (no --remote-debugger in
    // 0.7.10), so it cannot faithfully replay Electron traces; opt-in only.
    if (summary.verdict === "violation" && options.shrink) {
      summary.shrinkAttempted = true;
      const shrinkFd = fs.openSync(path.join(runDir, "shrink.log"), "w");
      await spawnToLog(
        bombadilBin,
        [
          "browser",
          "shrink",
          "--trace",
          tracePath,
          `http://127.0.0.1:${summary.vitePort}`,
          specPath,
          "--output-path",
          path.join(runDir, "trace-shrunk"),
          "--output-path-overwrite",
          "--time-limit",
          "2m",
        ],
        worktree,
        shrinkFd,
        180_000,
      );
      fs.closeSync(shrinkFd);
    }
  } catch (error) {
    summary.verdict = "infra";
    summary.error = error instanceof Error ? error.message : String(error);
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    stopInstance();
    if (!summary.teardownOk && launchedByUs && summary.verdict === "pass") {
      summary.verdict = "infra";
      summary.error =
        summary.error ?? "teardown failed: scoped instance may still be running";
    }
    fs.rmSync(fixtureDir, { recursive: true, force: true });
    summary.durationMs = Date.now() - startedAt.getTime();
    try {
      writeSummary();
    } catch {
      // The verdict exit code below still communicates the outcome.
    }
  }

  console.log(
    `pbt verdict=${summary.verdict} exit=${summary.bombadilExitCode} actions=${summary.actionsLogged} summary=${path.join(runDir, "summary.json")}`,
  );
  process.exitCode = exitCodeForVerdict(summary.verdict);
}

if (import.meta.main) {
  await main();
}