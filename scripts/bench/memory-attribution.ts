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
 * Release resource curve (idle → bench → post-benchmark idle), on the packaged
 * binary, waiting for the index before "idle" starts:
 *
 *   bun scripts/bench/memory-attribution.ts --vault ~/vault-25k --label 25k-r1 \
 *     --binary apps/desktop/dist-packages/linux-unpacked/desktop \
 *     --arg --no-sandbox --arg --remote-debugging-port=9222 \
 *     --curve --interval 1 --settle 60 --seconds 30 --post 60 \
 *     --bench all --wait-log '^\[index\] complete$'
 */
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
import { basename, join, resolve } from "node:path";

type Cli = {
  vault: string;
  label: string;
  binary: string;
  out: string;
  port: number;
  settle: number;
  seconds: number;
  bench: string | null;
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
  args: string[];
};

function parseCli(): Cli {
  const argv = process.argv.slice(2);
  const get = (name: string): string | undefined => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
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
  return {
    vault: resolve(vault),
    label: get("label") ?? `${basename(vault)}-${Date.now()}`,
    binary: resolve(get("binary") ?? "node_modules/.bin/electron"),
    out: resolve(get("out") ?? "target/mem-attribution"),
    port: Number(get("port") ?? 9222),
    settle: Number(get("settle") ?? 4),
    seconds: Number(get("seconds") ?? 5),
    bench: get("bench") ?? null,
    gc: !argv.includes("--no-gc"),
    keep: argv.includes("--keep"),
    reuse: argv.includes("--reuse"),
    openNote: argv.includes("--open-note"),
    curve: argv.includes("--curve"),
    interval: Number(get("interval") ?? 1),
    post: Number(get("post") ?? 60),
    waitLog: get("wait-log") ?? null,
    env,
    args,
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

/** Blocks until the spawned app's own stdout matches `pattern`. */
async function waitForLog(
  path: string,
  pattern: RegExp,
  timeoutMs = 900_000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if (pattern.test(readFileSync(path, "utf8"))) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`log pattern ${pattern} not seen in ${path}`);
}

async function waitForCdp(port: number, timeoutMs = 90_000): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const pages = (await (
        await fetch(`http://127.0.0.1:${port}/json/list`)
      ).json()) as { webSocketDebuggerUrl: string; type: string; url: string }[];
      const page = pages.find((p) => p.type === "page" && p.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(300);
  }
  throw new Error(`CDP did not open on :${port}`);
}

type Cdp = {
  ws: WebSocket;
  opened: Promise<void>;
  send: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
  evaluate: <T>(expression: string) => Promise<T | undefined>;
};

function connect(url: string): Cdp {
  const ws = new WebSocket(url);
  let nextId = 0;
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();
  ws.onmessage = (event) => {
    const msg = JSON.parse(String(event.data));
    if (!msg.id) return;
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
    else entry.resolve(msg.result);
  };
  const opened = new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error("CDP websocket error"));
  });
  const send = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<unknown>((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async <T>(expression: string): Promise<T | undefined> => {
    const result = (await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })) as { result?: { value?: T } };
    return result?.result?.value;
  };
  return { ws, opened, send, evaluate };
}

async function fetchProcessRoles(port: number): Promise<Map<number, string>> {
  const roles = new Map<number, string>();
  try {
    const version = (await (
      await fetch(`http://127.0.0.1:${port}/json/version`)
    ).json()) as { webSocketDebuggerUrl?: string };
    if (!version.webSocketDebuggerUrl) return roles;
    const browser = connect(version.webSocketDebuggerUrl);
    await browser.opened;
    const info = (await browser.send("SystemInfo.getProcessInfo")) as {
      processInfo?: { type: string; id: number }[];
    };
    for (const p of info.processInfo ?? []) {
      roles.set(p.id, p.type === "GPU" ? "gpu" : p.type);
    }
    browser.ws.close();
  } catch {
    // Chromium only exposes SystemInfo on recent builds; fall back to cmdline labels.
  }
  return roles;
}

async function openFirstNote(cdp: Cdp): Promise<boolean> {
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

  const env = {
    ...process.env,
    ...cli.env,
    XDG_DATA_HOME: dataDir,
    XDG_CACHE_HOME: cacheDir,
    XDG_CONFIG_HOME: configDir,
    BASALT_CDP: "1",
  };
  const appLog = join(outDir, "app.log");
  const appLogFd = openSync(appLog, "w");
  const proc = Bun.spawn([cli.binary, ...cli.args], {
    env,
    cwd: resolve("."),
    detached: true,
    stdout: appLogFd,
    stderr: appLogFd,
  });
  const rootPid = proc.pid;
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
    const wsUrl = await waitForCdp(cli.port);
    cdp = connect(wsUrl);
    await cdp.opened;

    if (cli.waitLog) {
      console.log(`[memory] waiting for app log: /${cli.waitLog}/`);
      await waitForLog(appLog, new RegExp(cli.waitLog, "m"));
      console.log("[memory] app log marker seen");
    }

    const reportsDir =
      process.env.BASALT_REPORTS_DIR ??
      `${process.env.TMPDIR ?? "/tmp"}/basalt-reports`;
    const summaryPath = `${reportsDir}/benchmarks-summary.md`;
    let benchBefore = 0;
    try {
      benchBefore = statSync(summaryPath).mtimeMs;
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
      console.log(`[memory] starting bench:${cli.bench}`);
      await cdp.evaluate(`window.runBench(${JSON.stringify(cli.bench)})`);
      const deadline = Date.now() + 900_000;
      let finished = false;
      while (Date.now() < deadline) {
        await sleep(2000);
        let mtime = 0;
        try {
          mtime = statSync(summaryPath).mtimeMs;
        } catch {}
        if (mtime > benchBefore) {
          finished = true;
          break;
        }
      }
      if (!finished) {
        // A slow bench used to overrun the window silently: the run then went
        // on to "post-benchmark idle" while the suite was still executing, so
        // the post window showed the benchmark's memory and the bench window
        // showed nothing. Fail loudly instead of publishing a misaligned curve.
        throw new Error(
          `benchmark ${cli.bench} did not finish within ${Math.round((Date.now() - (deadline - 900_000)) / 1000)}s`,
        );
      }
      console.log("[memory] benchmark finished");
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

    const roles = await fetchProcessRoles(cli.port);
    const resource = await measure(rootPid, curve ? 2 : cli.seconds, roles);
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
    };
    writeFileSync(join(outDir, "result.json"), JSON.stringify(result, null, 2));

    const lines = [
      `# Memory attribution — ${cli.label}`,
      "",
      `- Binary: \`${cli.binary}\``,
      `- Vault: \`${vault}\``,
      `- Args: ${cli.args.length ? `\`${cli.args.join(" ")}\`` : "none"}`,
      `- Bench: ${cli.bench ?? "none"}`,
      `- GC: ${cli.gc}`,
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
    try {
      closeSync(appLogFd);
    } catch {}
    cdp?.ws.close();
    if (!cli.keep) {
      try {
        process.kill(-rootPid, "SIGTERM");
      } catch {
        try {
          proc.kill();
        } catch {}
      }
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
