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
 */
import {
  mkdirSync,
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

function connect(url: string) {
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
    // Older CEF builds may not expose SystemInfo; fall back to cmdline labels.
  }
  return roles;
}

async function openFirstNote(cdp: ReturnType<typeof connect>): Promise<boolean> {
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
  const appData = join(dataDir, "com.basalt.desktop");
  mkdirSync(appData, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });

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
    BASALT_CDP: "1",
  };
  const proc = Bun.spawn([cli.binary, ...cli.args], {
    env,
    cwd: resolve("."),
    detached: true,
    stdout: "ignore",
    stderr: "ignore",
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

  let cdp: ReturnType<typeof connect> | null = null;
  try {
    const wsUrl = await waitForCdp(cli.port);
    cdp = connect(wsUrl);
    await cdp.opened;

    const reportsDir =
      process.env.BASALT_REPORTS_DIR ??
      `${process.env.TMPDIR ?? "/tmp"}/basalt-reports`;
    const summaryPath = `${reportsDir}/benchmarks-summary.md`;
    let benchBefore = 0;
    try {
      benchBefore = statSync(summaryPath).mtimeMs;
    } catch {}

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

    if (cli.bench) {
      const binaryHasBench = await cdp.evaluate(
        "typeof window.runBench === 'function'",
      );
      if (!binaryHasBench) throw new Error("runBench missing: build with VITE_BENCH=1");
      console.log(`[memory] starting bench:${cli.bench}`);
      await cdp.evaluate(`window.runBench(${JSON.stringify(cli.bench)})`);
      const deadline = Date.now() + 300_000;
      while (Date.now() < deadline) {
        await sleep(2000);
        let mtime = 0;
        try {
          mtime = statSync(summaryPath).mtimeMs;
        } catch {}
        if (mtime > benchBefore) break;
      }
      console.log("[memory] benchmark finished (or timed out)");
      await sleep(2000);
    }

    if (cli.gc && cdp) {
      await cdp.send("HeapProfiler.enable").catch(() => {});
      await cdp.send("HeapProfiler.collectGarbage").catch(() => {});
      await sleep(2000);
      await cdp.send("HeapProfiler.collectGarbage").catch(() => {});
      await sleep(1000);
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
    const resource = await measure(rootPid, cli.seconds, roles);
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
  } finally {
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
    process.exit(0);
  }
}

main().catch((err) => {
  console.error(`[memory] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
