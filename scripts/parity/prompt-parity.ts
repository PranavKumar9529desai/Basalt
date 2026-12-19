#!/usr/bin/env bun
/**
 * Prompt-parity gate CLI.
 *
 *   bun scripts/parity/prompt-parity.ts capture --tag baseline
 *   bun scripts/parity/prompt-parity.ts capture --tag candidate
 *   bun scripts/parity/prompt-parity.ts compare --baseline baseline --candidate candidate
 *   bun scripts/parity/prompt-parity.ts selftest
 *
 * Capture writes state-pinned PNGs + manifest.json; compare uses the shared
 * PNG/SSIM diff and exits nonzero on missing states, dimension mismatches,
 * threshold breaches or metadata drift. See scripts/parity/prompt-parity/README.md.
 */
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  capturePromptParity,
  defaultBinaryPath,
} from "./prompt-parity/capture";
import { compareCaptures } from "./prompt-parity/compare";
import {
  DEFAULT_MAX_CHANGED_PCT,
  DEFAULT_MIN_SSIM,
  readManifest,
} from "./prompt-parity/manifest";
import { runCompareSelftest } from "./prompt-parity/selftest";

const ROOT = path.resolve(import.meta.dir, "../..");

class UsageError extends Error {}
const DEFAULT_ROOT = path.join(ROOT, ".basalt/artifacts/prompt-parity-gate");

interface ParsedArgs {
  positional: string[];
  flags: Map<string, string | true>;
}

const VALUE_FLAGS = new Set([
  "tag",
  "root",
  "out",
  "binary",
  "baseline",
  "candidate",
  "calibrate-css",
  "port",
  "min-ssim",
  "max-changed-pct",
  "tolerance",
]);

function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (!token.startsWith("--")) {
      positional.push(token);
      continue;
    }
    const name = token.slice(2);
    if (!VALUE_FLAGS.has(name)) {
      if (["keep-profile", "help"].includes(name)) {
        flags.set(name, true);
        continue;
      }
      throw new UsageError(`unknown flag --${name}`);
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new UsageError(`--${name} requires a value`);
    }
    flags.set(name, value);
    i += 1;
  }
  return { positional, flags };
}

function flagValue(args: ParsedArgs, name: string): string | undefined {
  const value = args.flags.get(name);
  return typeof value === "string" ? value : undefined;
}

function requireValue(args: ParsedArgs, name: string): string {
  const value = flagValue(args, name);
  if (value === undefined) throw new Error(`missing --${name}`);
  return value;
}

function assertSafeTag(tag: string): void {
  if (
    tag.length === 0 ||
    tag === "." ||
    tag === ".." ||
    tag.includes("/") ||
    tag.includes("\\") ||
    tag.includes("\0")
  ) {
    throw new UsageError(`invalid --tag ${JSON.stringify(tag)}: use one directory name`);
  }
}

function resolveTagOrDir(value: string, root: string): string {
  if (existsSync(value)) return path.resolve(value);
  if (value.includes("/") || value.includes(path.sep)) return path.resolve(value);
  return path.join(root, value);
}

function printHelp(): void {
  console.log(`prompt-parity — state-pinned prompt visual gate

Commands:
  capture --tag <tag> [--root <dir>] [--binary <path>] [--calibrate-css <css>] [--keep-profile] [--port <n>]
  compare --baseline <tag|dir> --candidate <tag|dir> [--out <reportDir>] [--root <dir>] [--min-ssim <n>] [--max-changed-pct <n>] [--tolerance <n>]
  selftest

Exit codes: 0 success, 1 capture/comparison/assertion failure, 2 CLI usage error.

Defaults:
  --root       ${DEFAULT_ROOT}
  --binary     ${defaultBinaryPath()}
  thresholds   SSIM >= ${DEFAULT_MIN_SSIM}, changed pixels <= ${DEFAULT_MAX_CHANGED_PCT}%`);
}

async function runCapture(args: ParsedArgs): Promise<number> {
  const tag = requireValue(args, "tag");
  assertSafeTag(tag);
  const root = path.resolve(flagValue(args, "root") ?? DEFAULT_ROOT);
  const outDir = path.join(root, tag);
  const binary = path.resolve(flagValue(args, "binary") ?? defaultBinaryPath());
  const calibrationCss = flagValue(args, "calibrate-css") ?? null;
  const port = flagValue(args, "port");
  const started = Date.now();
  const result = await capturePromptParity({
    outDir,
    tag,
    binary,
    calibrationCss,
    keepProfile: args.flags.has("keep-profile"),
    port: port === undefined ? undefined : Number(port),
  });
  const passed = result.manifest.states.length;
  console.log(
    `[prompt-parity] captured ${passed} states tag=${tag} -> ${outDir} (${Math.round((Date.now() - started) / 100) / 10}s)`,
  );
  console.log(`[prompt-parity] manifest ${result.manifestPath}`);
  return 0;
}

function runCompare(args: ParsedArgs): number {
  const root = path.resolve(flagValue(args, "root") ?? DEFAULT_ROOT);
  const baseline = resolveTagOrDir(requireValue(args, "baseline"), root);
  const candidate = resolveTagOrDir(requireValue(args, "candidate"), root);
  const baseManifest = readManifest(baseline);
  const candManifest = readManifest(candidate);
  const outDir = path.resolve(
    flagValue(args, "out") ??
      path.join(
        root,
        "comparisons",
        `${baseManifest.tag}--${candManifest.tag}`,
      ),
  );
  const minSsim = flagValue(args, "min-ssim");
  const maxChangedPct = flagValue(args, "max-changed-pct");
  const tolerance = flagValue(args, "tolerance");
  const result = compareCaptures({
    baseline,
    candidate,
    outDir,
    minSsim: minSsim === undefined ? undefined : Number(minSsim),
    maxChangedPct: maxChangedPct === undefined ? undefined : Number(maxChangedPct),
    tolerance: tolerance === undefined ? undefined : Number(tolerance),
  });
  const { report } = result;
  console.log(
    `[prompt-parity] ${report.summary.passed}/${report.summary.states} states passed, ${report.summary.failed} failed`,
  );
  for (const failure of report.summary.overallFailures) {
    console.log(`[prompt-parity] OVERALL FAIL: ${failure}`);
  }
  for (const state of report.states) {
    if (state.status === "pass") continue;
    const m = state.metrics;
    const metric = m
      ? `ssim=${m.ssim.toFixed(6)} changed=${m.changedPct.toFixed(4)}% (${m.changedPixels}px) maxErr=${m.maxAbsError}`
      : "no metrics";
    console.log(`[prompt-parity] FAIL ${state.state}: ${state.reasons.join("; ")} [${metric}]`);
    if (state.baselineImage) console.log(`  baseline:  ${state.baselineImage}`);
    if (state.candidateImage) console.log(`  candidate: ${state.candidateImage}`);
  }
  console.log(`[prompt-parity] report ${result.reportMarkdownPath}`);
  console.log(`[prompt-parity] json   ${result.reportJsonPath}`);
  writeFileSync(
    path.join(outDir, "verdict.txt"),
    result.exitCode === 0 ? "PASS\n" : "FAIL\n",
  );
  return result.exitCode;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const [command, ...rest] = args.positional;
  if (args.flags.has("help")) {
    printHelp();
    return;
  }
  if (!command) {
    printHelp();
    process.exitCode = 2;
    return;
  }
  if (rest.length > 0) {
    throw new UsageError(`unexpected positional arguments: ${rest.join(" ")}`);
  }
  if (command === "capture") {
    process.exitCode = await runCapture(args);
    return;
  }
  if (command === "compare") {
    process.exitCode = runCompare(args);
    return;
  }
  if (command === "selftest") {
    runCompareSelftest();
    console.log("[prompt-parity] selftest PASS (identity, changed pixel, dimension mismatch, metadata mismatch, missing/extra state, missing image, vault mismatch)");
    return;
  }
  throw new UsageError(`unknown command "${command}" (try --help)`);
}

try {
  await main();
} catch (error) {
  console.error(`[prompt-parity] ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
