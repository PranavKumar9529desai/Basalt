#!/usr/bin/env bun
/**
 * Dev-only resource report for a running Basalt instance.
 *
 * Reads the process tree from /proc (Linux) and browser counters from CDP.
 * Nothing here is bundled into the app.
 *
 *   bun scripts/bench/resource-report.ts --label idle --seconds 5
 *   bun scripts/bench/resource-report.ts --pid 1234 --label graph
 */
import { readdirSync, readFileSync } from "node:fs";

type Proc = {
  pid: number;
  ppid: number;
  type: string;
  comm: string;
  pss: number;
  rss: number;
  threads: number;
  fds: number;
  cpu: number;
  read: number;
  write: number;
};

type Options = {
  pid?: number;
  label: string;
  seconds: number;
  cdpPort: number;
};

const args = process.argv.slice(2);
function arg(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
function findRoot(): number {
  // Electron: the browser (main) process is the one whose cmdline has no
  // `--type=` helper switch. Renderer/GPU/utility children all carry one.
  const out = Bun.spawnSync(["pgrep", "-f", "electron/dist/electron"]);
  for (const line of out.stdout.toString().trim().split("\n")) {
    const pid = Number(line);
    if (!pid) continue;
    const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8");
    // Renderer/GPU/utility children carry `--type=`; the browser process does not.
    if (cmd.includes("--type=")) continue;
    if (!cmd.includes("electron/dist/electron")) continue;
    return pid;
  }
  throw new Error("no running Basalt Electron main process; pass --pid");
}
function readProc(pid: number): Proc | null {
  try {
    const status = Object.fromEntries(
      readFileSync(`/proc/${pid}/status`, "utf8")
        .split("\n")
        .filter((l) => l.includes(":"))
        .map((l) => {
          const [k, ...v] = l.split(":");
          return [k.trim(), v.join(":").trim()];
        }),
    );
    const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
    const close = raw.lastIndexOf(")");
    const rest = raw.slice(close + 2).split(" ");
    const cpu = Number(rest[11]) + Number(rest[12]);
    const smaps = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
    const pss = Number(/^Pss:\s+(\d+)/m.exec(smaps)?.[1] ?? 0) * 1024;
    const rss = Number(/^Rss:\s+(\d+)/m.exec(smaps)?.[1] ?? 0) * 1024;
    let io = { read: 0, write: 0 };
    try {
      const rawIo = readFileSync(`/proc/${pid}/io`, "utf8");
      io = {
        read: Number(/read_bytes:\s+(\d+)/.exec(rawIo)?.[1] ?? 0),
        write: Number(/write_bytes:\s+(\d+)/.exec(rawIo)?.[1] ?? 0),
      };
    } catch {}
    const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8");
    const type = /--type=([a-z-]+)/.exec(cmdline)?.[1] ?? "main";
    return {
      pid,
      ppid: Number(status.PPid),
      type,
      comm: status.Name,
      pss,
      rss,
      threads: Number(status.Threads),
      fds: readdirSync(`/proc/${pid}/fd`).length,
      cpu,
      read: io.read,
      write: io.write,
    };
  } catch {
    return null;
  }
}
function tree(root: number): Proc[] {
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
function cpuCores(): number[] {
  const lines = readFileSync("/proc/stat", "utf8").split("\n");
  return lines
    .filter((l) => /^cpu\d+\s/.test(l))
    .map((l) => {
      const v = l.trim().split(/\s+/).slice(1).map(Number);
      return v.reduce((a, b) => a + b, 0) - (v[3] ?? 0) - (v[4] ?? 0);
    });
}
type Cdp = {
  send: (method: string, params?: object) => Promise<any>;
  eval: (expression: string) => Promise<any>;
  close: () => void;
};
async function connectCdp(port: number): Promise<Cdp | null> {
  try {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    if (!pages[0]) return null;
    const ws = new WebSocket(pages[0].webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error("CDP websocket failed"));
    });
    let id = 0;
    const pending = new Map<number, (v: any) => void>();
    ws.onmessage = (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)!(msg);
        pending.delete(msg.id);
      }
    };
    const send = (method: string, params = {}) => {
      const n = ++id;
      ws.send(JSON.stringify({ id: n, method, params }));
      return new Promise<any>((resolve) => pending.set(n, resolve));
    };
    const evalJs = async (expression: string) => {
      const r = await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      return r.result?.result?.value;
    };
    await send("Performance.enable");
    await evalJs(`
      (() => {
        window.__resourceLongTasks = { count: 0, total: 0 };
        window.__resourceObserver?.disconnect();
        window.__resourceObserver = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            window.__resourceLongTasks.count++;
            window.__resourceLongTasks.total += e.duration;
          }
        });
        window.__resourceObserver.observe({ entryTypes: ["longtask"] });
      })()
    `);
    return { send, eval: evalJs, close: () => ws.close() };
  } catch {
    return null;
  }
}
async function processKinds(port: number): Promise<Map<number, string>> {
  try {
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error("CDP browser websocket failed"));
    });
    const result = await new Promise<any>((resolve) => {
      ws.onmessage = (event) => resolve(JSON.parse(String(event.data)));
      ws.send(JSON.stringify({ id: 1, method: "SystemInfo.getProcessInfo" }));
    });
    ws.close();
    return new Map(
      (result.result?.processInfo ?? []).map((p: any) => [
        p.id as number,
        String(p.type),
      ]),
    );
  } catch {
    return new Map();
  }
}

async function cdpMetrics(cdp: Cdp | null): Promise<Record<string, number>> {
  if (!cdp) return {};
  const r = await cdp.send("Performance.getMetrics");
  const metrics = Object.fromEntries(
    (r.result?.metrics ?? []).map((m: any) => [m.name, m.value]),
  );
  const memory = await cdp.eval(
    `performance.memory ? { used: performance.memory.usedJSHeapSize, total: performance.memory.totalJSHeapSize } : null`,
  );
  const longTasks = await cdp.eval(`window.__resourceLongTasks ?? null`);
  const dom = await cdp.eval(
    `({ lines: document.querySelectorAll(".cm-line").length, widgets: document.querySelectorAll(".cm-table-block,.cm-mermaid-container,.cm-callout-header").length })`,
  );
  return {
    JSHeapUsedMB: (memory?.used ?? 0) / 1048576,
    JSHeapTotalMB: (memory?.total ?? 0) / 1048576,
    Nodes: metrics.Nodes ?? 0,
    LayoutCount: metrics.LayoutCount ?? 0,
    RecalcStyleCount: metrics.RecalcStyleCount ?? 0,
    ScriptDurationMs: (metrics.ScriptDuration ?? 0) * 1000,
    TaskDurationMs: (metrics.TaskDuration ?? 0) * 1000,
    LongTasks: longTasks?.count ?? 0,
    LongTaskMs: longTasks?.total ?? 0,
    RenderLines: dom?.lines ?? 0,
    RenderWidgets: dom?.widgets ?? 0,
  };
}
const fmt = (n: number, digits = 1) =>
  n >= 1024 * 1024
    ? `${(n / 1048576).toFixed(digits)} MB`
    : `${(n / 1024).toFixed(digits)} KB`;

const opts: Options = {
  pid: arg("pid") ? Number(arg("pid")) : undefined,
  label: arg("label") ?? "snapshot",
  seconds: Number(arg("seconds") ?? 5),
  cdpPort: Number(arg("cdp") ?? 9222),
};
const root = opts.pid ?? findRoot();
const cdp = await connectCdp(opts.cdpPort);
const startCores = cpuCores();
const first = tree(root);
const beforeMetrics = await cdpMetrics(cdp);
await Bun.sleep(opts.seconds * 1000);
const last = tree(root);
const endCores = cpuCores();
const afterMetrics = await cdpMetrics(cdp);
const kinds = await processKinds(opts.cdpPort);

const firstByPid = new Map(first.map((p) => [p.pid, p]));
const procs = last.map((p) => {
  const b = firstByPid.get(p.pid);
  return {
    ...p,
    type: kinds.get(p.pid) ?? (p.type === "main" ? "browser" : "cef-child"),
    cpuDelta: Math.max(0, p.cpu - (b?.cpu ?? p.cpu)),
    readDelta: Math.max(0, p.read - (b?.read ?? p.read)),
    writeDelta: Math.max(0, p.write - (b?.write ?? p.write)),
  };
});
const byType = new Map<string, { count: number; pss: number; cpu: number }>();
for (const p of procs) {
  const e = byType.get(p.type) ?? { count: 0, pss: 0, cpu: 0 };
  e.count++;
  e.pss += p.pss;
  e.cpu += p.cpuDelta;
  byType.set(p.type, e);
}
const totalPss = procs.reduce((s, p) => s + p.pss, 0);
const totalRss = procs.reduce((s, p) => s + p.rss, 0);
const totalCpuTicks = procs.reduce((s, p) => s + p.cpuDelta, 0);
const hz = 100;
const cpuSeconds = totalCpuTicks / hz;
const corePct = endCores.map((v, i) =>
  (((v - startCores[i]) / (opts.seconds * hz)) * 100).toFixed(1),
);

console.log(`## Resource report — ${opts.label}`);
console.log(`\n- root pid: ${root}`);
console.log(`- window: ${opts.seconds}s`);
console.log(`- processes: ${procs.length}`);
console.log(`- PSS total: ${fmt(totalPss)} (RSS ${fmt(totalRss)})`);
console.log(`- CPU time: ${cpuSeconds.toFixed(2)}s (${((cpuSeconds / opts.seconds) * 100).toFixed(1)}% of one core)`);
console.log(`- per core: ${corePct.join(", ")}%\n`);

console.log("| type | processes | PSS | CPU time (s) |");
console.log("|---|---:|---:|---:|");
for (const [type, e] of [...byType.entries()].sort((a, b) => b[1].pss - a[1].pss)) {
  console.log(`| ${type} | ${e.count} | ${fmt(e.pss)} | ${(e.cpu / hz).toFixed(2)} |`);
}

console.log("\n| pid | type | comm | threads | fds | PSS | RSS | CPU (s) | I/O read/write |");
console.log("|---:|---|---|---:|---:|---:|---:|---:|---|");
for (const p of [...procs].sort((a, b) => b.pss - a.pss).slice(0, 15)) {
  console.log(
    `| ${p.pid} | ${p.type} | ${p.comm} | ${p.threads} | ${p.fds} | ${fmt(p.pss)} | ${fmt(p.rss)} | ${(p.cpuDelta / hz).toFixed(2)} | ${fmt(p.readDelta)} / ${fmt(p.writeDelta)} |`,
  );
}

const delta = (k: keyof typeof afterMetrics) =>
  Number(afterMetrics[k] ?? 0) - Number(beforeMetrics[k] ?? 0);
console.log("\n| browser metric | delta | final |");
console.log("|---|---:|---:|");
for (const k of Object.keys(afterMetrics)) {
  const value = afterMetrics[k];
  const d = delta(k as keyof typeof afterMetrics);
  console.log(
    `| ${k} | ${Number.isFinite(d) ? d.toFixed(1) : "-"} | ${Number.isFinite(value) ? value.toFixed(1) : "-"} |`,
  );
}
cdp?.close();
process.exit(0);
