#!/usr/bin/env bun
/**
 * Per-mapping memory attribution for a running Basalt (Electron) instance.
 *
 * `resource-report.ts` answers "which process costs what". This answers the next
 * question: *inside* a process, which mapping owns the bytes — anon heap
 * (mimalloc / partition_alloc / V8) versus file-backed code and data. It is how
 * the 163 MB `anon:mimalloc` figure in
 * `docs/resource-usage/resource-baseline-electron-release.md` was obtained.
 *
 * Nothing here is bundled into the app.
 *
 *   bun scripts/bench/smaps-attribution.mjs            # newest Basalt root pid
 *   bun scripts/bench/smaps-attribution.mjs --pid 1234
 *   bun scripts/bench/smaps-attribution.mjs --min 1    # show processes >= 1 MB
 */
import { readFileSync, readlinkSync, readdirSync } from "node:fs";

const argv = process.argv.slice(2);
const get = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const minMb = Number(get("min") ?? 5);

const mb = (bytes) => (bytes / 1048576).toFixed(1);

function role(pid) {
  const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8");
  const type = /--type=([a-z-]+)/.exec(cmdline)?.[1];
  const sub = /--utility-sub-type=([A-Za-z0-9_.]+)/.exec(cmdline)?.[1];
  return type ? (sub ?? type) : "browser";
}

/**
 * The browser process is the only one whose cmdline has no `--type=`, and its
 * executable is Electron itself. Matching on the cmdline alone is not enough:
 * any shell whose arguments mention this repo ("Basalt-electron") would match.
 */
function findRoot() {
  for (const pid of readdirSync("/proc").map(Number).filter((n) => n > 0)) {
    try {
      const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8");
      if (cmdline.includes("--type=")) continue;
      const exe = readlinkSync(`/proc/${pid}/exe`);
      if (!/linux-unpacked\/|electron\/dist\/electron$/.test(exe)) continue;
      return pid;
    } catch {}
  }
  throw new Error("no running Basalt process; pass --pid");
}

function tree(root) {
  const procs = [];
  for (const pid of readdirSync("/proc").map(Number).filter((n) => n > 0)) {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      procs.push({ pid, ppid });
    } catch {}
  }
  const keep = new Set([root]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of procs) {
      if (keep.has(p.ppid) && !keep.has(p.pid)) {
        keep.add(p.pid);
        changed = true;
      }
    }
  }
  return procs.filter((p) => keep.has(p.pid)).map((p) => p.pid);
}

/** Groups one process's smaps by VMA pathname; loudest mapping wins the space. */
function breakdown(pid) {
  const byMap = new Map();
  let current = "[other]";
  for (const line of readFileSync(`/proc/${pid}/smaps`, "utf8").split("\n")) {
    const head = /^[0-9a-f]+-[0-9a-f]+\s+\S+\s+\S+\s+\S+\s+(\S+)\s*(.*)$/.exec(
      line,
    );
    if (head) {
      const path = head[2].trim();
      current = path || (head[1] === "00:00" ? "[anon]" : "[anon-shared]");
      continue;
    }
    const rss = /^Rss:\s+(\d+)/.exec(line);
    const pss = /^Pss:\s+(\d+)/.exec(line);
    if (!rss && !pss) continue;
    const entry = byMap.get(current) ?? { rss: 0, pss: 0 };
    if (rss) entry.rss += Number(rss[1]) * 1024;
    else entry.pss += Number(pss[1]) * 1024;
    byMap.set(current, entry);
  }
  let anon = 0;
  let file = 0;
  for (const [name, entry] of byMap) {
    if (name.startsWith("[") || !name.includes("/")) anon += entry.pss;
    else file += entry.pss;
  }
  const top = [...byMap.entries()].sort((a, b) => b[1].pss - a[1].pss);
  return { anon, file, top };
}

const root = Number(get("pid") ?? findRoot());
const rows = [];
for (const pid of tree(root)) {
  try {
    const rollup = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
    const pss = Number(/^Pss:\s+(\d+)/m.exec(rollup)[1]) * 1024;
    const rss = Number(/^Rss:\s+(\d+)/m.exec(rollup)[1]) * 1024;
    rows.push({ pid, role: role(pid), pss, rss, ...breakdown(pid) });
  } catch {}
}

rows.sort((a, b) => b.pss - a.pss);
let total = 0;
for (const row of rows) {
  total += row.pss;
  if (row.pss < minMb * 1048576) continue;
  console.log(
    `\n== ${row.role} (pid ${row.pid}) PSS ${mb(row.pss)} MB, RSS ${mb(row.rss)} MB`,
  );
  console.log(
    `   anon PSS ${mb(row.anon)} MB | file-backed PSS ${mb(row.file)} MB`,
  );
  for (const [name, entry] of row.top) {
    if (entry.pss < 1048576) continue;
    console.log(`   ${mb(entry.pss).padStart(8)} MB  ${name.slice(0, 110)}`);
  }
}
console.log(`\nTotal PSS across ${rows.length} processes: ${mb(total)} MB`);
