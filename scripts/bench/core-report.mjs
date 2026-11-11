#!/usr/bin/env node
/**
 * Core-engine baseline for the Electron build (ADR-091 §8.4 / §8.6).
 *
 * Measures the native core directly — no Chromium in the loop — so the numbers
 * are stable and cheap to re-run during optimization work:
 *
 *   warm boot   : `set_vault` → `get_vault_tree` stops growing
 *   cold index  : same, after the vault's regenerable cache is deleted
 *   search      : 200 queries through `search_content`
 *   memory      : process RSS (VmRSS) across the phases, plus trim
 *   transport   : `event_queue_stats` (bounded queue health)
 *
 * Usage:
 *   node scripts/bench/core-report.mjs --vault /path/to/vault [--cold] [--addon path]
 *
 * `--cold` deletes `<cache>/<vault>_<hash>.redb` and `search_<hash>/` first.
 * Those are regenerable caches; the vault itself is never touched.
 *
 * App-level PSS (what the process tree costs with Chromium attached) comes from
 * `scripts/bench/resource-report.ts` against a running instance.
 */
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};

const vault = option("vault");
if (!vault) {
  console.error("usage: node scripts/bench/core-report.mjs --vault <path> [--cold] [--addon <file>]");
  process.exit(2);
}

const repoRoot = path.resolve(import.meta.dirname, "../..");
const addonPath = path.resolve(
  option("addon", path.join(repoRoot, "target/release/libbasalt.node")),
);
const addon = require(addonPath);

const QUERIES = [
  "architecto",
  "voluptas",
  "blanditiis",
  "consequatur",
  "autem",
  "eiusmod",
  "tempor",
  "lorem",
  "ipsum",
  "dolor",
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function rssMB() {
  const raw = readFileSync("/proc/self/status", "utf8");
  return Number(/VmRSS:\s+(\d+)/.exec(raw)?.[1] ?? 0) / 1024;
}

/**
 * Cache files derive from the vault basename plus a djb2 hash and live in the
 * addon's cache dir (`app_cache_dir()` = `<XDG_CACHE_HOME>/basalt`). The older
 * `com.basalt.desktop` directory belongs to the pre-napi app and must not be
 * used here — clearing it silently produced "warm" runs labelled cold.
 */
function clearVaultCache() {
  const cacheDir = path.join(
    process.env.XDG_CACHE_HOME ?? path.join(homedir(), ".cache"),
    "basalt",
  );
  const stem = path.basename(vault);
  const removed = [];
  let entries = [];
  try {
    entries = readdirSync(cacheDir);
  } catch {
    return removed;
  }
  for (const entry of entries) {
    if (!entry.startsWith(stem)) continue;
    if (!entry.endsWith(".redb") && !entry.startsWith("search_")) continue;
    rmSync(path.join(cacheDir, entry), { recursive: true, force: true });
    removed.push(entry);
  }
  return removed;
}

/**
 * Wait for the indexer's own completion signal.
 *
 * The tree snapshot is NOT a completion signal: a cold index mutates it
 * batch-by-batch and the byte count can plateau between batches. Polling it
 * declared "finished" while 25k notes were still being parsed, and searches
 * then measured CPU contention (p95 ~900 ms) instead of the index.
 *
 * `vault://indexing-complete` is emitted by the indexer itself; it is the only
 * honest signal. Tree stability remains a bounded fallback.
 */
async function waitForIndex(events, maxSeconds = 180) {
  const deadline = Date.now() + maxSeconds * 1000;
  while (Date.now() < deadline) {
    if (events.some((e) => e.event === "vault://indexing-complete")) {
      return { signal: "indexing-complete" };
    }
    await sleep(100);
  }
  console.warn(`[core-report] no indexing-complete within ${maxSeconds}s; fell back to tree stability`);
  return { signal: "timeout" };
}

async function main() {
  if (flag("cold")) {
    const removed = clearVaultCache();
    console.log(`[core-report] cleared cache: ${removed.join(", ") || "(none found)"}`);
  }

  const initMessage = addon.initApp();
  const events = [];
  addon.setEventEmitter((err, envelope) => {
    if (err) return;
    events.push(typeof envelope === "string" ? JSON.parse(envelope) : envelope);
  });

  const rssStart = rssMB();
  const bootStart = process.hrtime.bigint();
  const boot = await addon.invoke("set_vault", { path: vault });
  // `set_vault` resolves as soon as the boot payload is built; indexing (if any)
  // continues on a detached thread, so both phases are reported separately.
  const setVaultMs = Number(process.hrtime.bigint() - bootStart) / 1e6;
  // Only a cold boot indexes. A warm boot has no completion event to wait for,
  // so waiting would burn the full timeout on every run.
  const indexStart = process.hrtime.bigint();
  const completion = boot?.indexing === true || boot?.status === "cold_boot"
    ? await waitForIndex(events)
    : { signal: "not-indexing" };
  const indexMs = Number(process.hrtime.bigint() - indexStart) / 1e6;
  const treeBytes = (await addon.invokeBinary("get_vault_tree", {})).byteLength;
  const rssAfterIndex = rssMB();

  const treeStart = process.hrtime.bigint();
  await addon.invokeBinary("get_vault_tree", {});
  const treeReadMs = Number(process.hrtime.bigint() - treeStart) / 1e6;

  const latencies = [];
  for (let i = 0; i < 200; i++) {
    const start = process.hrtime.bigint();
    await addon.invoke("search_content", { query: QUERIES[i % QUERIES.length], limit: 50 });
    latencies.push(Number(process.hrtime.bigint() - start) / 1e6);
  }
  latencies.sort((a, b) => a - b);
  const at = (p) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))];

  const rssAfterSearch = rssMB();
  addon.trimMemory();
  await sleep(300);
  const rssAfterTrim = rssMB();

  console.log(`\n## Core report — ${path.basename(vault)} (${flag("cold") ? "cold" : "warm"})`);
  console.log(`\n- addon: \`${path.relative(repoRoot, addonPath)}\``);
  console.log(`- init: ${initMessage}`);
  console.log(`- boot status: ${boot?.status ?? "?"} (set_vault returned in ${setVaultMs.toFixed(0)} ms)`);
  console.log(`- index completion: ${completion.signal} after ${indexMs.toFixed(0)} ms`);
  console.log(`- tree snapshot: ${treeBytes} B, read in ${treeReadMs.toFixed(2)} ms`);
  console.log(`- event transport: ${addon.eventQueueStats()}`);
  console.log(`- events observed: ${events.length}\n`);
  console.log("| phase | RSS (MB) |");
  console.log("|---|---:|");
  console.log(`| after init | ${rssStart.toFixed(1)} |`);
  console.log(`| after indexing | ${rssAfterIndex.toFixed(1)} |`);
  console.log(`| after 200 searches | ${rssAfterSearch.toFixed(1)} |`);
  console.log(`| after trim_memory() | ${rssAfterTrim.toFixed(1)} |\n`);
  console.log("| search_content | ms |");
  console.log("|---|---:|");
  console.log(`| p50 | ${at(0.5).toFixed(2)} |`);
  console.log(`| p95 | ${at(0.95).toFixed(2)} |`);
  console.log(`| p99 | ${at(0.99).toFixed(2)} |`);
  console.log(`| max | ${latencies[latencies.length - 1].toFixed(2)} |`);
}

await main();
// The addon owns watcher/flusher threads; the process must exit explicitly.
process.exit(0);
