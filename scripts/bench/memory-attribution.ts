#!/usr/bin/env bun
/**
 * Memory attribution harness for Basalt.
 *
 * Launches an isolated Basalt profile against one vault, optionally runs the
 * benchmark suite, forces GC, and records per-process PSS/RSS/USS plus CDP
 * JS-heap and DOM counters. It never reuses the real app profile.
 *
 *   bun scripts/bench/memory-attribution.ts --vault /tmp/basalt-mem/vault-25k --label 25k-idle
 *   bun scripts/bench/memory-attribution.ts --vault /tmp/basalt-mem/vault-25k --label 25k-bench --bench all
 *   bun scripts/bench/memory-attribution.ts --vault /tmp/basalt-mem/empty-vault --label nogpu --arg --disable-gpu
 *
 * The three Chromium anti-background-throttling flags are passed by default so
 * frame-based surfaces keep a foreground rAF cadence. Pass `--no-anti-throttle`
 * only when measuring the browser's background behaviour itself.
 *
 * Release resource curve (idle → bench → post-benchmark idle), on the packaged
 * binary, waiting for the index before "idle" starts:
 *
 *   bun scripts/bench/memory-attribution.ts --vault ~/vault-25k --label 25k-r1 \
 *     --binary apps/desktop/dist-packages/linux-unpacked/desktop \
 *     --arg --no-sandbox --arg --remote-debugging-port=9222 \
 *     --curve --interval 1 --settle 60 --seconds 30 --post 60 \
 *     --bench all --wait-log '^\[index\] complete$'
 */
import { connect, type Cdp } from "../agent/cdp";
import {
  assertReportDirConsistent,
  DEFAULT_REPORT_FILE,
} from "./report-path";
import {
  collectRafTimeoutsSince,
  evaluateEnvironment,
  maxLoadavg,
  parseWindowState,
  readHostLoadavg,
  snapshotReportMtimes,
  summarizeWindowStates,
  type WindowStateSample,
} from "./environment";
import {
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

/** V8 flag requested through `BASALT_V8_FLAGS`; main applies it as the
 *  `js-flags` switch before `ready` so renderer `global.gc()` is available to
 *  the suite's quiescence step. Only the env handoff is needed — no CLI arg. */
const BENCH_GC_FLAG = "--js-flags=--expose-gc";

/** Chromium throttles rAF and timers in a background or occluded window. The
 *  surfaces measure dispatch → next painted frame, so throttling shows up as
 *  250 ms `nextFrame()` fallbacks (editor) or a hung bare `frame()` (canvas).
 *  Keep foreground cadence by default; `--no-anti-throttle` restores raw
 *  browser behaviour when that is what is being measured. */
const ANTI_THROTTLE_ARGS: readonly string[] = [
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
];

type Cli = {
  vault: string;
  label: string;
  binary: string;
  out: string;
  port: number;
  settle: number;
  seconds: number;
  bench: string | null;
  tiers: string[];
  /** Milliseconds to wait for a slow suite (canvas is >900 s at 1000 cards). */
  benchTimeoutMs: number;
  /** Inactivity watchdog per phase/tier heartbeat (0 disables). */
  phaseTimeoutMs: number;
  /** Report file watched for completion; the summary unless a surface writes its own. */
  reportFile: string;
  gc: boolean;
  keep: boolean;
  reuse: boolean;
  openNote: boolean;
  /** Continuous 1 Hz sampling of the process tree (idle → bench → post). */
  curve: boolean;
  interval: number;
  /** Seconds to settle *after* the benchmark before sampling post-benchmark idle. */
  post: number;
  /** Regex on the app log that must match before the idle phase starts (e.g. index done). */
  waitLog: string | null;
  env: Record<string, string>;
  /** Suppress Chromium window-background throttling for frame-based surfaces. */
  antiThrottle: boolean;
  args: string[];
};

function parseCli(): Cli {
  const argv = process.argv.slice(2);
  const get = (name: string): string | undefined => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const getAll = (name: string): string[] => {
    const out: string[] = [];
    for (let i = 0; i < argv.length; i += 1) {
      if (argv[i] === `--${name}` && argv[i + 1] !== undefined) {
        out.push(argv[i + 1]!);
      }
    }
    return out;
  };
  const vault = get("vault");
  if (!vault) throw new Error("--vault is required");
  const args: string[] = [];
  const env: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--arg") {
      const value = argv[i + 1];
      if (!value) throw new Error("--arg needs a value");
      args.push(value);
      i++;
    }
    if (argv[i] === "--env") {
      const value = argv[i + 1];
      if (!value || !value.includes("=")) throw new Error("--env needs KEY=VALUE");
      const [key, ...rest] = value.split("=");
      env[key] = rest.join("=");
      i++;
    }
  }
  const antiThrottle = !argv.includes("--no-anti-throttle");
  const launchArgs = antiThrottle
    ? Array.from(new Set([...ANTI_THROTTLE_ARGS, ...args]))
    : args;
  return {
    vault: resolve(vault),
    label: get("label") ?? `${basename(vault)}-${Date.now()}`,
    binary: resolve(get("binary") ?? "node_modules/.bin/electron"),
    out: resolve(get("out") ?? "target/mem-attribution"),
    port: Number(get("port") ?? 9222),
    settle: Number(get("settle") ?? 4),
    seconds: Number(get("seconds") ?? 5),
    bench: get("bench") ?? null,
    tiers: getAll("tier"),
    benchTimeoutMs: Number(get("bench-timeout") ?? 900_000),
    phaseTimeoutMs: Number(get("phase-timeout") ?? 60_000),
    reportFile: get("report-file") ?? DEFAULT_REPORT_FILE,
    gc: !argv.includes("--no-gc"),
    keep: argv.includes("--keep"),
    reuse: argv.includes("--reuse"),
    openNote: argv.includes("--open-note"),
    curve: argv.includes("--curve"),
    interval: Number(get("interval") ?? 1),
    post: Number(get("post") ?? 60),
    waitLog: get("wait-log") ?? null,
    env,
    antiThrottle,
    args: launchArgs,
  };
}

type Proc = {
  pid: number;
  ppid: number;
  type: string;
  pss: number;
  rss: number;
  uss: number;
  cpu: number;
};

type DomCounters = {
  nodes: number;
  documents: number;
  jsEventListeners: number;
};

type PageInfo = {
  tabs: number;
  editors: number;
  heap: { used: number; total: number } | null;
  title: string;
};

function readProc(pid: number): Proc | null {
  try {
    const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
    const close = raw.lastIndexOf(")");
    const rest = raw.slice(close + 2).split(" ");
    const ppid = Number(rest[1]);
    const cpu = Number(rest[11]) + Number(rest[12]);
    const smaps = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
    const kb = (key: string) =>
      Number(new RegExp(`^${key}:\\s+(\\d+)`, "m").exec(smaps)?.[1] ?? 0) *
      1024;
    const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8");
    const type = /--type=([a-z-]+)/.exec(cmdline)?.[1] ?? "browser";
    return {
      pid,
      ppid,
      type,
      pss: kb("Pss"),
      rss: kb("Rss"),
      uss: kb("Private_Clean") + kb("Private_Dirty"),
      cpu,
    };
  } catch {
    return null;
  }
}

function processTree(root: number): Proc[] {
  const all = readdirSync("/proc")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .map(readProc)
    .filter((p): p is Proc => p !== null);
  const keep = new Set([root]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of all) {
      if (keep.has(p.ppid) && !keep.has(p.pid)) {
        keep.add(p.pid);
        changed = true;
      }
    }
  }
  return all.filter((p) => keep.has(p.pid));
}

function verifyArgs(root: number, args: string[]): string[] {
  const cmdline = readFileSync(`/proc/${root}/cmdline`, "utf8");
  return args.filter((a) => !cmdline.includes(a));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const WINDOW_STATE_EXPR =
  "({visibilityState: document.visibilityState, hidden: document.hidden, hasFocus: document.hasFocus()})";

type Sample = {
  /** ms since the sampler started. */
  t: number;
  phase: string;
  processes: number;
  pss: number;
  rss: number;
  uss: number;
  /** CPU time consumed between this sample and the previous one, in ms. */
  cpu: number;
  byType: Record<string, number>;
};

/**
 * Samples the whole process tree every `intervalMs` so the benchmark's *peak*
 * is a real maximum instead of an endpoint reading. CPU is a per-sample delta,
 * so the series can be averaged without knowing the jiffy clock.
 */
function startSampler(root: number, intervalMs: number) {
  const samples: Sample[] = [];
  const lastCpu = new Map<number, number>();
  let phase = "boot";
  const t0 = Date.now();
  const tick = () => {
    const procs = processTree(root);
    let pss = 0;
    let rss = 0;
    let uss = 0;
    let cpuJiffies = 0;
    const byType: Record<string, number> = {};
    for (const p of procs) {
      pss += p.pss;
      rss += p.rss;
      uss += p.uss;
      const previous = lastCpu.get(p.pid);
      lastCpu.set(p.pid, p.cpu);
      if (previous !== undefined) cpuJiffies += Math.max(0, p.cpu - previous);
      const role = p.pid === root ? "browser" : p.type;
      byType[role] = (byType[role] ?? 0) + p.pss;
    }
    samples.push({
      t: Date.now() - t0,
      phase,
      processes: procs.length,
      pss,
      rss,
      uss,
      cpu: cpuJiffies * 10,
      byType,
    });
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  return {
    mark(next: string) {
      phase = next;
    },
    stop() {
      clearInterval(timer);
      tick();
      samples[samples.length - 1].phase = phase;
      session.samples = samples;
    },
  };
}

/** Aggregates a slice of the curve into the numbers we actually report. */
function summarize(samples: Sample[]) {
  if (samples.length === 0) return null;
  const mean = (pick: (s: Sample) => number) =>
    samples.reduce((sum, s) => sum + pick(s), 0) / samples.length;
  const peak = samples.reduce((a, b) => (b.pss > a.pss ? b : a));
  const byType: Record<string, number> = {};
  for (let i = 0; i < samples.length; i++) {
    const weight = 1 / samples.length;
    for (const [type, pss] of Object.entries(samples[i].byType)) {
      byType[type] = (byType[type] ?? 0) + pss * weight;
    }
  }
  const cpuMs = samples.reduce((sum, s) => sum + s.cpu, 0);
  return {
    samples: samples.length,
    processes: Math.round(mean((s) => s.processes)),
    pssMean: mean((s) => s.pss),
    pssPeak: peak.pss,
    pssPeakAt: peak.t,
    rssMean: mean((s) => s.rss),
    rssPeak: samples.reduce((a, b) => Math.max(a, b.rss), 0),
    ussMean: mean((s) => s.uss),
    cpuMs,
    byType,
  };
}

const phaseSamples = (phase: string) =>
  (session.samples ?? []).filter((s) => s.phase === phase);

/** Phase bucket filled by `startSampler().stop()`. */
const session: { samples: Sample[] | null } = { samples: null };

async function collectGarbage(cdp: Cdp) {
  await cdp.send("HeapProfiler.enable").catch(() => {});
  await cdp.send("HeapProfiler.collectGarbage").catch(() => {});
  await sleep(2000);
  await cdp.send("HeapProfiler.collectGarbage").catch(() => {});
  await sleep(1000);
}

function tailLog(path: string, lines = 20): string {
  try {
    const content = readFileSync(path, "utf8").trimEnd();
    if (!content) return "(empty app.log)";
    return content.split("\n").slice(-lines).join("\n");
  } catch {
    return "(app.log unreadable)";
  }
}

/** Blocks until the spawned app's own stdout matches `pattern` or it exits. */
async function waitForLog(
  path: string,
  pattern: RegExp,
  proc: { exitCode: number | null },
  timeoutMs = 900_000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if (pattern.test(readFileSync(path, "utf8"))) return;
    } catch {}
    if (proc.exitCode !== null) {
      throw new Error(
        `app exited (${proc.exitCode}) before log pattern ${pattern}\n${tailLog(path)}`,
      );
    }
    await sleep(250);
  }
  throw new Error(`log pattern ${pattern} not seen in ${path}\n${tailLog(path)}`);
}

async function fetchProcessRoles(port: number): Promise<Map<number, string>> {
  const roles = new Map<number, string>();
  try {
    const browser = await connect({ port, kind: "browser", waitMs: 1_000 });
    const info = (await browser.send<{
      processInfo?: { type: string; id: number }[];
    }>("SystemInfo.getProcessInfo")) ?? {};
    for (const p of info.processInfo ?? []) {
      roles.set(p.id, p.type === "GPU" ? "gpu" : p.type);
    }
    browser.close();
  } catch {
    // Chromium only exposes SystemInfo on recent builds; fall back to cmdline labels.
  }
  return roles;
}

async function openFirstNote(cdp: Cdp): Promise<boolean> {
  const openedViaAgent = await cdp
    .evaluate<boolean>(`(async () => {
      const agent = window.__basaltAgent;
      if (!agent || typeof agent.call !== "function") return false;
      for (const q of ["Bench", "Welcome", "a", "e", ""]) {
        const res = await agent.call("search", { query: q, limit: 1 });
        const hits = Array.isArray(res?.data?.results) ? res.data.results : [];
        if (hits.length > 0 && hits[0]?.path) {
          const opened = await agent.call("note_open", { path: hits[0].path });
          if (opened?.ok) return true;
        }
      }
      return false;
    })()`)
    .catch(() => false);
  if (openedViaAgent) {
    await sleep(300);
    const editors = await cdp.evaluate<number>(
      "document.querySelectorAll('.cm-editor').length",
    );
    if ((editors ?? 0) > 0) return true;
  }

  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    modifiers: 2,
    key: "o",
    code: "KeyO",
    windowsVirtualKeyCode: 79,
    nativeVirtualKeyCode: 79,
  });
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    modifiers: 2,
    key: "o",
    code: "KeyO",
    windowsVirtualKeyCode: 79,
    nativeVirtualKeyCode: 79,
  });
  await sleep(700);
  let hasOption = await cdp.evaluate<boolean>(
    "document.querySelectorAll('[role=option]').length > 0",
  );
  if (!hasOption) {
    await cdp.evaluate(`(() => {
      const input = document.querySelector('[role=combobox]');
      if (!input) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'A');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(700);
    hasOption = await cdp.evaluate<boolean>(
      "document.querySelectorAll('[role=option]').length > 0",
    );
  }
  if (!hasOption) return false;
  await cdp.evaluate(
    "document.querySelector('[role=option]')?.click(); true",
  );
  await sleep(2000);
  const editors = await cdp.evaluate<number>(
    "document.querySelectorAll('.cm-editor').length",
  );
  return (editors ?? 0) > 0;
}

async function measure(root: number, seconds: number, roles: Map<number, string>) {
  const startCpu = new Map<number, number>();
  const first = processTree(root);
  for (const p of first) startCpu.set(p.pid, p.cpu);
  await sleep(seconds * 1000);
  const procs = processTree(root);
  let pss = 0;
  let rss = 0;
  let uss = 0;
  let cpu = 0;
  const byType: Record<string, { n: number; pss: number; rss: number; cpu: number }> = {};
  for (const p of procs) {
    const role = p.pid === root ? "browser" : (roles.get(p.pid) ?? p.type);
    pss += p.pss;
    rss += p.rss;
    uss += p.uss;
    cpu += p.cpu - (startCpu.get(p.pid) ?? p.cpu);
    const t = (byType[role] ??= { n: 0, pss: 0, rss: 0, cpu: 0 });
    t.n++;
    t.pss += p.pss;
    t.rss += p.rss;
    t.cpu += p.cpu - (startCpu.get(p.pid) ?? p.cpu);
  }
  return {
    processes: procs.length,
    pss,
    rss,
    uss,
    cpu,
    byType,
    procs: procs
      .map((p) => ({
        ...p,
        type: p.pid === root ? "browser" : (roles.get(p.pid) ?? p.type),
      }))
      .sort((a, b) => b.pss - a.pss),
  };
}

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

async function main() {
  const cli = parseCli();
  const outDir = join(cli.out, cli.label.replace(/[^a-z0-9_.-]+/gi, "-"));
  if (!cli.reuse) rmSync(outDir, { recursive: true, force: true });
  const dataDir = join(outDir, "data");
  const cacheDir = join(outDir, "cache");
  // Electron's Chromium profile follows XDG_CONFIG_HOME, not XDG_DATA_HOME.
  // Without this, every run reads and writes ~/.config/desktop — the real
  // user profile, which makes reps non-isolated and pollutes their cache.
  const configDir = join(outDir, "config");
  const appData = join(dataDir, "com.basalt.desktop");
  mkdirSync(appData, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(configDir, { recursive: true });

  const vault = resolve(cli.vault);
  if (!statSync(vault).isDirectory()) throw new Error(`not a directory: ${vault}`);
  writeFileSync(
    join(appData, "config.json"),
    JSON.stringify(
      {
        last_vault: vault,
        vaults: [
          {
            id: `mem-${basename(vault)}`,
            path: vault,
            name: basename(vault),
            last_opened: Math.floor(Date.now() / 1000),
          },
        ],
        settings: { theme: "odyssey" },
      },
      null,
      2,
    ),
  );

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...cli.env,
    XDG_DATA_HOME: dataDir,
    XDG_CACHE_HOME: cacheDir,
    XDG_CONFIG_HOME: configDir,
    BASALT_CDP: "1",
    ...(cli.gc ? { BASALT_V8_FLAGS: BENCH_GC_FLAG } : {}),
  };
  // Coding-agent harnesses often set ELECTRON_RUN_AS_NODE=1 for their own Node
  // children. Inherited here it boots Electron as plain Node, where `app` is
  // undefined and the renderer never starts. agent:dev sanitizes it too.
  delete env.ELECTRON_RUN_AS_NODE;
  // Native Wayland compositors gate `wl_surface.frame` on window visibility/focus,
  // stalling `requestAnimationFrame` in `settleBenchHost` and `frame()` even with
  // `--disable-background-timer-throttling`. Force XWayland/X11 when `DISPLAY`
  // is present (overriding parent-shell `wayland` defaults) unless
  // `BASALT_BENCH_WAYLAND=1` or `--ozone-platform` is explicitly set.
  const spawnArgs = [...cli.args];
  if (
    cli.antiThrottle &&
    process.platform === "linux" &&
    env.DISPLAY &&
    env.BASALT_BENCH_WAYLAND !== "1" &&
    !spawnArgs.some((a) => a.startsWith("--ozone-platform"))
  ) {
    env.ELECTRON_OZONE_PLATFORM_HINT = "x11";
    env.OZONE_PLATFORM = "x11";
    env.XDG_SESSION_TYPE = "x11";
    spawnArgs.push("--ozone-platform=x11");
  }
  // Derive the watched path from the app's own report directory and reject a
  // disagreeing override before launch — otherwise a finished report is
  // mistaken for a watchdog timeout.
  const watchedPath = join(assertReportDirConsistent(env), cli.reportFile);
  const appLog = join(outDir, "app.log");
  const appLogFd = openSync(appLog, "w");
  const loadBefore = readHostLoadavg();
  const proc = Bun.spawn([cli.binary, ...spawnArgs], {
    env,
    cwd: resolve("."),
    detached: true,
    stdout: appLogFd,
    stderr: appLogFd,
  });
  const rootPid = proc.pid;
  const killProcessGroup = () => {
    try {
      process.kill(-rootPid, "SIGTERM");
    } catch {
      try {
        proc.kill();
      } catch {}
    }
  };
  const onSignal = (sig: NodeJS.Signals) => {
    killProcessGroup();
    process.exit(sig === "SIGINT" ? 130 : 143);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  const startedAt = new Date().toISOString();
  console.log(`[memory] launched ${cli.label} pid=${rootPid} vault=${vault}`);
  if (cli.args.length) {
    await sleep(1500);
    const missing = verifyArgs(rootPid, cli.args);
    console.log(
      missing.length
        ? `[memory] WARNING args not in main cmdline: ${missing.join(" ")}`
        : `[memory] args present in main cmdline: ${cli.args.join(" ")}`,
    );
  }

  let cdp: Cdp | null = null;
  let failure: unknown = null;
  try {
    cdp = await connect({ port: cli.port, waitMs: 90_000 });
    const windowSamples: WindowStateSample[] = [];
    const sampleWindow = async () => {
      if (!cdp) return;
      const raw = await cdp
        .evaluate<unknown>(WINDOW_STATE_EXPR)
        .catch(() => null);
      const sample = parseWindowState(raw);
      if (sample) windowSamples.push(sample);
    };

    if (cli.waitLog) {
      console.log(`[memory] waiting for app log: /${cli.waitLog}/`);
      await waitForLog(appLog, new RegExp(cli.waitLog, "m"), proc);
      console.log("[memory] app log marker seen");
    }
    await sampleWindow();
    const reportsDir = dirname(watchedPath);
    const reportMtimesBefore = snapshotReportMtimes(reportsDir);

    let benchBefore = 0;
    try {
      benchBefore = statSync(watchedPath).mtimeMs;
    } catch {}

    const curve = cli.curve ? startSampler(rootPid, cli.interval * 1000) : null;

    await sleep(cli.settle * 1000);

    if (cli.bench || cli.openNote) {
      const editors = await cdp.evaluate<number>(
        "document.querySelectorAll('.cm-editor').length",
      );
      if ((editors ?? 0) === 0) {
        const opened = await openFirstNote(cdp);
        console.log(`[memory] opened note: ${opened}`);
      }
    }

    if (curve) {
      if (cli.gc) await collectGarbage(cdp);
      curve.mark("idle");
      await sleep(cli.seconds * 1000);
    }

    if (cli.bench) {
      curve?.mark("bench");
      const binaryHasBench = await cdp.evaluate(
        "typeof window.runBench === 'function'",
      );
      if (!binaryHasBench) throw new Error("runBench missing: build with VITE_BENCH=1");
      await sampleWindow();
      console.log(`[memory] starting bench:${cli.bench}`);
      const benchOpts =
        cli.tiers.length > 0 ? `, ${JSON.stringify({ tierFilter: cli.tiers })}` : "";
      const benchStarted = cdp.evaluate(
        `window.runBench(${JSON.stringify(cli.bench)}${benchOpts})`,
      );
      // `bench-timeout` used to apply only after `runBench` resolved, so a
      // dead app or a stuck suite hung the runner forever. Race the evaluate
      // against child exit and the deadline so the run always fails loudly.
      const benchOutcome = await Promise.race([
        benchStarted.then(() => "finished" as const),
        proc.exited.then((code) => `exit:${code}` as const),
        new Promise<"timeout">((resolve) => {
          setTimeout(() => resolve("timeout"), cli.benchTimeoutMs);
        }),
      ]);
      if (benchOutcome === "timeout") {
        throw new Error(
          `benchmark ${cli.bench} evaluate did not return within ${Math.round(cli.benchTimeoutMs / 1000)}s`,
        );
      }
      if (benchOutcome.startsWith("exit:")) {
        throw new Error(
          `app exited (${benchOutcome.slice("exit:".length)}) while benchmark ${cli.bench} was starting`,
        );
      }
      const benchLaunchAt = Date.now();
      const deadline = benchLaunchAt + cli.benchTimeoutMs;
      const progressPath = join(dirname(watchedPath), "bench-progress.json");
      let lastProgressAt = benchLaunchAt;
      let lastProgressSeq = -1;
      let lastProgressState: {
        surface?: string | null;
        tier?: string | null;
        phase?: string | null;
        event?: string;
      } = {};
      let finished = false;
      while (Date.now() < deadline) {
        await sleep(1000);
        if (proc.exitCode !== null) {
          throw new Error(
            `app exited (${proc.exitCode}) before benchmark ${cli.bench} wrote its report\n${tailLog(appLog)}`,
          );
        }
        try {
          const pStat = statSync(progressPath);
          if (pStat.mtimeMs >= benchLaunchAt - 500) {
            const parsed = JSON.parse(readFileSync(progressPath, "utf8")) as {
              seq?: number;
              event?: string;
              surface?: string | null;
              tier?: string | null;
              phase?: string | null;
            };
            if (typeof parsed.seq === "number" && parsed.seq !== lastProgressSeq) {
              lastProgressSeq = parsed.seq;
              lastProgressAt = Date.now();
              lastProgressState = parsed;
              console.log(
                `[memory] progress surface=${parsed.surface ?? "?"} tier=${parsed.tier ?? "-"} phase=${parsed.phase ?? "-"} event=${parsed.event ?? "?"}`,
              );
            }
          }
        } catch {}
        let mtime = 0;
        try {
          mtime = statSync(watchedPath).mtimeMs;
        } catch {}
        if (mtime > benchBefore) {
          finished = true;
          break;
        }
        if (
          cli.phaseTimeoutMs > 0 &&
          Date.now() - lastProgressAt > cli.phaseTimeoutMs
        ) {
          const stalledFor = Math.round((Date.now() - lastProgressAt) / 1000);
          throw new Error(
            `benchmark ${cli.bench} stalled for ${stalledFor}s ` +
              `(surface=${lastProgressState.surface ?? "?"}, ` +
              `tier=${lastProgressState.tier ?? "-"}, ` +
              `phase=${lastProgressState.phase ?? "-"}, ` +
              `lastEvent=${lastProgressState.event ?? "none"})\n${tailLog(appLog)}`,
          );
        }
      }
      if (!finished) {
        // A slow bench used to overrun the window silently: the run then went
        // on to "post-benchmark idle" while the suite was still executing, so
        // the post window showed the benchmark's memory and the bench window
        // showed nothing. Fail loudly instead of publishing a misaligned curve.
        throw new Error(
          `benchmark ${cli.bench} did not finish within ${Math.round(cli.benchTimeoutMs / 1000)}s`,
        );
      }
      console.log("[memory] benchmark finished");
      await sampleWindow();
      await sleep(2000);
    }

    if (curve) {
      curve.mark("post-bench");
      if (cli.gc) await collectGarbage(cdp);
      curve.mark("post");
      await sleep(cli.post * 1000);
      curve.mark("post-window");
      await sleep(cli.seconds * 1000);
      curve.stop();
    } else if (cli.gc) {
      await collectGarbage(cdp);
    }

    const dom = cdp
      ? ((await cdp.send("Memory.getDOMCounters").catch(() => null)) as
          | DomCounters
          | null)
      : null;
    const page = cdp
      ? ((await cdp
          .evaluate<PageInfo>(
            `({tabs:document.querySelectorAll('[role=tab]').length,editors:document.querySelectorAll('.cm-editor').length,heap:performance.memory?{used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize}:null,title:document.title})`,
          )
          .catch(() => null)) ?? null)
      : null;

    await sampleWindow();
    const roles = await fetchProcessRoles(cli.port);
    const resource = await measure(rootPid, curve ? 2 : cli.seconds, roles);
    const loadAfter = readHostLoadavg();
    const raf = collectRafTimeoutsSince(reportsDir, reportMtimesBefore);
    const windowSummary = summarizeWindowStates(windowSamples);
    const evaluated = evaluateEnvironment({
      loadavg: maxLoadavg(loadBefore, loadAfter),
      window: windowSummary,
      rafTimeouts: raf.rafTimeouts,
      rafTimeoutSources: raf.sources,
    });
    const environment = {
      loadavgBefore: loadBefore,
      loadavgAfter: loadAfter,
      ...evaluated,
      windowSamples,
    };
    const curveSummary = curve
      ? {
          interval: cli.interval,
          settle: cli.settle,
          idleWindow: cli.seconds,
          postSettle: cli.post,
          idle: summarize(phaseSamples("idle")),
          bench: summarize(phaseSamples("bench")),
          peak: summarize([
            ...phaseSamples("bench"),
            ...phaseSamples("post-bench"),
          ]),
          post: summarize(phaseSamples("post-window")),
          samples: session.samples,
        }
      : null;
    const result = {
      label: cli.label,
      startedAt,
      binary: cli.binary,
      vault,
      args: cli.args,
      env: cli.env,
      bench: cli.bench,
      gc: cli.gc,
      page,
      dom,
      resource,
      curve: curveSummary,
      environment,
      valid: evaluated.valid,
      invalidReasons: evaluated.invalidReasons,
    };
    writeFileSync(join(outDir, "result.json"), JSON.stringify(result, null, 2));

    const formatLoad = (load: typeof loadBefore) =>
      `${load.one.toFixed(2)}/${load.five.toFixed(2)}/${load.fifteen.toFixed(2)} (${load.cpus} CPUs)`;
    const lines = [
      `# Memory attribution — ${cli.label}`,
      "",
      `- Binary: \`${cli.binary}\``,
      `- Vault: \`${vault}\``,
      `- Args: ${cli.args.length ? `\`${cli.args.join(" ")}\`` : "none"}`,
      `- Bench: ${cli.bench ?? "none"}`,
      `- GC: ${cli.gc}`,
      `- Valid: ${evaluated.valid ? "yes" : "no"}`,
      `- Host loadavg (1/5/15m): ${formatLoad(evaluated.loadavg ?? loadAfter)}; before ${formatLoad(loadBefore)}; after ${formatLoad(loadAfter)}`,
      `- Window: ${windowSummary.samples} samples, visibility=[${windowSummary.visibilityStates.join(", ")}], hidden=${windowSummary.hiddenSamples}, unfocused=${windowSummary.unfocusedSamples}`,
      `- rAF timeouts: ${raf.rafTimeouts}${raf.sources.length ? ` (${raf.sources.join(", ")})` : ""}`,
      ...evaluated.invalidReasons.map((reason) => `- Invalid reason: ${reason}`),
      `- Tabs: ${page?.tabs ?? "?"}; editors: ${page?.editors ?? "?"}`,
      `- JS heap: ${page?.heap ? `${mb(page.heap.used)} / ${mb(page.heap.total)} MB used/total` : "?"}`,
      `- DOM: ${dom ? `${dom.nodes} nodes, ${dom.documents} docs, ${dom.jsEventListeners} listeners` : "?"}`,
      "",
      `## Processes`,
      "",
      `| type | n | PSS | RSS | CPU (s) |`,
      `|---|---:|---:|---:|---:|`,
      ...Object.entries(resource.byType)
        .sort((a, b) => b[1].pss - a[1].pss)
        .map(
          ([type, v]) =>
            `| ${type} | ${v.n} | ${mb(v.pss)} MB | ${mb(v.rss)} MB | ${(v.cpu / 1e9).toFixed(2)} |`,
        ),
      "",
      `**Total:** ${resource.processes} processes, **${mb(resource.pss)} MB PSS**, ${mb(resource.rss)} MB RSS, ${mb(resource.uss)} MB USS.`,
      "",
      ...(curveSummary
        ? [
            `## Curve`,
            "",
            `Sampled every ${cli.interval}s: settle ${cli.settle}s → idle ${cli.seconds}s → bench \`${cli.bench ?? "none"}\` → post-settle ${cli.post}s → post window ${cli.seconds}s (GC before idle and post).`,
            "",
            `| Phase | Processes | PSS mean | PSS peak | RSS mean | USS mean | CPU (s) |`,
            `|---|---:|---:|---:|---:|---:|---:|`,
            ...(
              [
                ["idle", curveSummary.idle],
                ["bench", curveSummary.bench],
                ["peak", curveSummary.peak],
                ["post", curveSummary.post],
              ] as const
            )
              .filter(([, s]) => s !== null)
              .map(
                ([name, s]) =>
                  `| ${name} | ${s!.processes} | ${mb(s!.pssMean)} MB | ${mb(s!.pssPeak)} MB${name === "peak" ? ` @${(s!.pssPeakAt / 1000).toFixed(0)}s` : ""} | ${mb(s!.rssMean)} MB | ${mb(s!.ussMean)} MB | ${(s!.cpuMs / 1000).toFixed(2)} |`,
              ),
            "",
          ]
        : []),
      `## Largest processes`,
      "",
      `| pid | type | PSS | RSS | USS |`,
      `|---:|---|---:|---:|---:|`,
      ...resource.procs
        .slice(0, 10)
        .map(
          (p) =>
            `| ${p.pid} | ${p.type} | ${mb(p.pss)} MB | ${mb(p.rss)} MB | ${mb(p.uss)} MB |`,
        ),
      "",
    ];
    writeFileSync(join(outDir, "result.md"), lines.join("\n"));
    console.log(lines.join("\n"));
  } catch (err) {
    // `process.exit(0)` in `finally` used to swallow every failure: the run
    // exited clean with no report. Re-throw after cleanup instead.
    failure = err;
  } finally {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    try {
      closeSync(appLogFd);
    } catch {}
    cdp?.ws.close();
    if (!cli.keep) {
      killProcessGroup();
      await sleep(1000);
    }
  }
  if (failure) throw failure;
  process.exit(0);
}

main().catch((err) => {
  console.error(`[memory] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
