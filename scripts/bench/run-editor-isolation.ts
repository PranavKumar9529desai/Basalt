#!/usr/bin/env bun
/**
 * One-command `editor-isolation` suite run.
 *
 * Generates a deterministic 25k fixture vault, builds the packaged bench
 * binary, runs the editor-isolation surface through the memory-attribution
 * harness, observes the report at the path derived from the application's own
 * report directory, and archives the report with the vault manifest.
 *
 *   bun run bench:editor-isolation -- --out docs/benchmarks/<date>-editor-isolation
 *
 * The watched path is `<TMPDIR>/basalt-reports/bench-editor-isolation.md`.
 * A conflicting BASALT_REPORTS_DIR fails before the build or launch. No bench
 * timing, sampling, phase definition or assertion logic lives in this file.
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  generateFixtureVault,
  serializeManifest,
  type VaultManifest,
  VAULT_MANIFEST_FILE,
  DEFAULT_NOTE_COUNT,
} from "./fixture-vault";
import {
  appTempRoot,
  assertReportDirConsistent,
  ISOLATION_REPORT_FILE,
  watchedReportPath,
} from "./report-path";
import {
  evaluateEnvironment,
  parseRafTimeoutsFromMarkdown,
  readBenchValidity,
  readHostLoadavg,
  type BenchEnvironment,
} from "./environment";

const ROOT = resolve(import.meta.dirname, "../..");
const HARNESS = join(ROOT, "scripts/bench/memory-attribution.ts");
const REPORT_FILE = ISOLATION_REPORT_FILE;
const SURFACE = "editor-isolation";

type Cli = {
  label: string;
  notes: number;
  port: number;
  binary: string;
  out: string;
  skipBuild: boolean;
  force: boolean;
  chromeArgs: string[];
};

function parseCli(argv: string[]): Cli {
  const get = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const chromeArgs: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--chrome-arg" && argv[i + 1]) chromeArgs.push(argv[++i]);
  }
  const label = (get("label") ?? "editor-isolation").replace(/[^a-z0-9_.-]+/gi, "-");
  const date = new Date().toISOString().slice(0, 10);
  return {
    label,
    notes: Number(get("notes") ?? DEFAULT_NOTE_COUNT),
    port: Number(get("port") ?? 9344),
    binary: resolve(get("binary") ?? "apps/desktop/dist-packages/linux-unpacked/desktop"),
    out: resolve(get("out") ?? `docs/benchmarks/${date}-editor-isolation`),
    skipBuild: argv.includes("--skip-build"),
    force: argv.includes("--force"),
    chromeArgs,
  };
}

/** Read the report only if the application wrote a fresh one at the derived path. */
export function observeReport(watchedPath: string, beforeMtimeMs: number): string {
  let stat;
  try {
    stat = statSync(watchedPath);
  } catch {
    throw new Error(
      `No report at ${watchedPath}. The app writes ${REPORT_FILE} to <TMPDIR>/basalt-reports; ` +
        "check the surface id and the packaged build before treating this as a timeout.",
    );
  }
  if (stat.mtimeMs <= beforeMtimeMs) {
    throw new Error(`Report ${watchedPath} was not refreshed by the suite run.`);
  }
  return readFileSync(watchedPath, "utf8");
}

/** Archive the verbatim report bytes and the manifest that identifies the vault. */
export function archiveRun(args: {
  outDir: string;
  watchedPath: string;
  manifest: VaultManifest;
  reportText: string;
  label: string;
  environment?: BenchEnvironment | null;
}): void {
  const { outDir, watchedPath, manifest, reportText, label, environment } = args;
  mkdirSync(outDir, { recursive: true });
  copyFileSync(watchedPath, join(outDir, REPORT_FILE));
  writeFileSync(join(outDir, VAULT_MANIFEST_FILE), serializeManifest(manifest));
  const run = {
    surface: SURFACE,
    label,
    watchedReportPath: watchedPath,
    reportSha256: createHash("sha256").update(reportText).digest("hex"),
    manifestSha256: createHash("sha256").update(serializeManifest(manifest)).digest("hex"),
    vault: manifest,
    ...(environment
      ? {
          environment,
          valid: environment.valid,
          invalidReasons: environment.invalidReasons,
        }
      : {}),
  };
  writeFileSync(join(outDir, "run.json"), `${JSON.stringify(run, null, 2)}\n`);
}

async function runCommand(cmd: string, args: string[], cwd: string): Promise<void> {
  console.log(`[editor-isolation] $ ${cmd} ${args.join(" ")}`);
  const proc = Bun.spawn([cmd, ...args], {
    cwd,
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await proc.exited;
  if (code !== 0) throw new Error(`${cmd} exited ${code}`);
}

async function runEditorIsolation(
  cli: Cli,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  // Derive first: an override that disagrees must fail before any build/launch.
  assertReportDirConsistent(env);
  const watchedPath = watchedReportPath(REPORT_FILE, env);

  if (existsSync(cli.out) && !cli.force) {
    throw new Error(
      `Archive folder ${cli.out} already exists; pass --out <new folder> or --force.`,
    );
  }
  if (!Number.isInteger(cli.notes) || cli.notes <= 0) {
    throw new Error(`--notes must be a positive integer, got ${cli.notes}`);
  }

  if (!cli.skipBuild) await runCommand("bun", ["run", "build:bench"], ROOT);
  if (!existsSync(cli.binary)) {
    throw new Error(`packaged binary missing: ${cli.binary} (run without --skip-build)`);
  }

  const vaultDir = join(appTempRoot(env), `basalt-ei-${cli.label}`);
  const manifest = generateFixtureVault(vaultDir, cli.notes);
  console.log(
    `[editor-isolation] vault=${vaultDir} notes=${manifest.noteCount} sha256=${manifest.sha256}`,
  );

  let before = 0;
  try {
    before = statSync(watchedPath).mtimeMs;
  } catch {}

  await runCommand("bun", [
    HARNESS,
    "--vault",
    vaultDir,
    "--label",
    cli.label,
    "--port",
    String(cli.port),
    "--binary",
    cli.binary,
    "--arg",
    "--no-sandbox",
    "--arg",
    `--remote-debugging-port=${cli.port}`,
    ...cli.chromeArgs.flatMap((arg) => ["--arg", arg]),
    "--bench",
    SURFACE,
    "--report-file",
    REPORT_FILE,
    "--env",
    `TMPDIR=${appTempRoot(env)}`,
    "--wait-log",
    "^\\[index\\] complete$",
  ], ROOT);

  const reportText = observeReport(watchedPath, before);
  const resultPath = join(
    ROOT,
    "target/mem-attribution",
    cli.label.replace(/[^a-z0-9_.-]+/gi, "-"),
    "result.json",
  );
  const recorded = readBenchValidity(resultPath);
  const environment: BenchEnvironment = recorded?.environment
    ? {
        ...recorded.environment,
        valid: recorded.valid,
        invalidReasons: recorded.invalidReasons,
      }
    : evaluateEnvironment({
        loadavg: readHostLoadavg(),
        window: null,
        rafTimeouts: parseRafTimeoutsFromMarkdown(reportText),
      });
  if (!environment.valid) {
    console.warn(
      `[editor-isolation] warning: measurement invalid: ${environment.invalidReasons.join("; ")}`,
    );
  }
  archiveRun({
    outDir: cli.out,
    watchedPath,
    manifest,
    reportText,
    label: cli.label,
    environment,
  });
  console.log(`[editor-isolation] archived ${join(cli.out, REPORT_FILE)} and manifest`);
}

if (import.meta.main) {
  runEditorIsolation(parseCli(process.argv.slice(2))).catch((err: unknown) => {
    console.error(`[editor-isolation] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
