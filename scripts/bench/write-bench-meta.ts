#!/usr/bin/env bun
/**
 * Records build metadata next to the unpacked benchmark binary so `bench:doctor`
 * and `run-prod-bench.ts` can verify `VITE_BENCH=1` and source freshness.
 */
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const resourcesDir = resolve(
  root,
  "apps/desktop/dist-packages/linux-unpacked/resources",
);
if (!existsSync(resourcesDir)) {
  throw new Error(`unpacked benchmark resources missing: ${resourcesDir}`);
}

const head = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: root });
const gitHead =
  head.exitCode === 0 ? head.stdout.toString("utf8").trim() : null;

const meta = {
  viteBench: true,
  gitHead,
  builtAt: new Date().toISOString(),
};
writeFileSync(
  resolve(resourcesDir, "bench-meta.json"),
  `${JSON.stringify(meta, null, 2)}\n`,
);
console.log(`[build:bench] wrote bench-meta.json (${gitHead ?? "unknown"})`);
