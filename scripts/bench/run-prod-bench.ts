#!/usr/bin/env bun
/**
 * Packaged `VITE_BENCH=1` benchmark runner.
 *
 * Defaults to a cached deterministic 25k-note vault, an ephemeral free DevTools
 * port, a short `/tmp` TMPDIR (to stay under Chromium's Unix-socket path
 * limit), a 60s per-phase inactivity watchdog, and XWayland on Linux when
 * `DISPLAY` is available. Archives verbatim reports, `vault-manifest.json`, and
 * `run.json` with SHA-256 hashes into `--out`.
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import {
  DEFAULT_NOTE_COUNT,
  generateFixtureVault,
  serializeManifest,
  VAULT_MANIFEST_FILE,
  type VaultManifest,
} from "./fixture-vault";
import {
  appTempRoot,
  assertReportDirConsistent,
  DEFAULT_REPORT_FILE,
  watchedReportPath,
} from "./report-path";
import {
  evaluateEnvironment,
  parseRafTimeoutsFromMarkdown,
  readBenchValidity,
  readHostLoadavg,
} from "./environment";

const root = resolve(import.meta.dir, "../..");
const defaultBinary = resolve(
  root,
  "apps/desktop/dist-packages/linux-unpacked/desktop",
);

const argv = process.argv.slice(2);
const value = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const values = (name: string): string[] => {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === `--${name}` && argv[i + 1] !== undefined) {
      out.push(argv[i + 1]!);
    }
  }
  return out;
};
const hasFlag = (name: string): boolean => argv.includes(`--${name}`);

/** Fail before launch when a stale app still owns an explicit CDP port. */
function assertPortFree(port: number): Promise<void> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once("error", (error: NodeJS.ErrnoException) => {
      reject(
        new Error(
          error.code === "EADDRINUSE"
            ? `DevTools port ${port} is already in use; stop the stale app first`
            : `cannot probe DevTools port ${port}: ${error.message}`,
        ),
      );
    });
    probe.once("listening", () => probe.close(() => resolvePort()));
    probe.listen(port, "127.0.0.1");
  });
}

function allocateFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.once("listening", () => {
      const addr = probe.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      probe.close(() => {
        if (port > 0) resolvePort(port);
        else reject(new Error("failed to allocate ephemeral DevTools port"));
      });
    });
    probe.listen(0, "127.0.0.1");
  });
}

function countMarkdownFiles(dir: string): number {
  let count = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) count += countMarkdownFiles(full);
    else if (entry.isFile() && entry.name.endsWith(".md")) count += 1;
  }
  return count;
}

function ensureVault(
  explicitVault: string | undefined,
  smallVault: boolean,
  tempRoot: string,
): { vault: string; manifest: VaultManifest | null } {
  if (!explicitVault) {
    const cachedVault = join(tempRoot, "basalt-bench-vault-25k");
    const manifestPath = join(cachedVault, VAULT_MANIFEST_FILE);
    if (existsSync(manifestPath)) {
      try {
        const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as VaultManifest;
        if (parsed.noteCount >= DEFAULT_NOTE_COUNT && existsSync(join(cachedVault, "Bench Note 00001.md"))) {
          console.log(
            `[prod-bench] reusing cached 25k vault (${cachedVault}, sha256=${parsed.sha256.slice(0, 12)})`,
          );
          return { vault: cachedVault, manifest: parsed };
        }
      } catch {}
    }
    console.log(`[prod-bench] generating 25k fixture vault at ${cachedVault}…`);
    const manifest = generateFixtureVault(cachedVault, DEFAULT_NOTE_COUNT);
    writeFileSync(manifestPath, serializeManifest(manifest));
    return { vault: cachedVault, manifest };
  }

  const vault = resolve(root, explicitVault);
  if (!existsSync(vault)) {
    throw new Error(`vault does not exist: ${vault}`);
  }
  const manifestPath = join(vault, VAULT_MANIFEST_FILE);
  let manifest: VaultManifest | null = null;
  if (existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as VaultManifest;
    } catch {}
  }
  const noteCount = manifest?.noteCount ?? countMarkdownFiles(vault);
  if (noteCount < DEFAULT_NOTE_COUNT && !smallVault) {
    throw new Error(
      `vault ${vault} has only ${noteCount} notes (< ${DEFAULT_NOTE_COUNT}); ` +
        `AGENTS.md §6 requires ≥25k notes. Omit --vault to use the cached 25k vault, ` +
        `or pass --small-vault explicitly for a local smoke check.`,
    );
  }
  return { vault, manifest };
}

function checkBinaryMeta(binaryPath: string): void {
  const metaPath = resolve(binaryPath, "../resources/bench-meta.json");
  if (!existsSync(metaPath)) {
    console.warn(
      `[prod-bench] warning: ${metaPath} missing (run \`bun run build:bench\` or \`bun run build:bench:fast\` to record freshness metadata)`,
    );
    return;
  }
  try {
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as {
      viteBench?: boolean;
      gitHead?: string | null;
      builtAt?: string;
    };
    if (meta.viteBench !== true) {
      throw new Error(`binary at ${binaryPath} was not built with VITE_BENCH=1`);
    }
    const head = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: root });
    const currentHead =
      head.exitCode === 0 ? head.stdout.toString("utf8").trim() : null;
    if (meta.gitHead && currentHead && meta.gitHead !== currentHead) {
      console.warn(
        `[prod-bench] warning: packaged binary was built at ${meta.gitHead.slice(0, 9)}, ` +
          `workspace HEAD is ${currentHead.slice(0, 9)}. Run \`bun run build:bench:fast\` if you changed JS/TS.`,
      );
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("VITE_BENCH=1")) throw err;
  }
}

const binary = resolve(root, value("binary") ?? defaultBinary);
if (!existsSync(binary)) {
  throw new Error(`prod bench binary missing at ${binary}: run \`bun run build:bench\` first`);
}
checkBinaryMeta(binary);

const surface = value("bench") ?? "all";
const tiers = values("tier");
const label = value("label") ?? `prod-${surface}`;
const timeout = Number(value("timeout") ?? 600_000);
const phaseTimeout = Number(value("phase-timeout") ?? 60_000);
const explicitPort = value("port");
const port = explicitPort ? Number(explicitPort) : await allocateFreePort();
if (explicitPort) await assertPortFree(port);

const reportFile = value("report-file") ?? DEFAULT_REPORT_FILE;
const smallVault = hasFlag("small-vault");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const baseTempRoot = appTempRoot(env);
const shortTmp = value("tmp")
  ? resolve(root, value("tmp")!)
  : join(baseTempRoot, `basalt-pb-${process.pid}`);
mkdirSync(shortTmp, { recursive: true });
env.TMPDIR = shortTmp;
assertReportDirConsistent(env);

const { vault, manifest } = ensureVault(value("vault"), smallVault, baseTempRoot);
const out = resolve(root, value("out") ?? `target/prod-bench/${label}`);
mkdirSync(out, { recursive: true });

// Native Wayland suppresses `wl_surface.frame` on unfocused/off-screen windows,
// stalling `requestAnimationFrame` in `settleBenchHost` and `frame()`. Force
// XWayland (`x11`) whenever `DISPLAY` is available (overriding parent-shell
// `ELECTRON_OZONE_PLATFORM_HINT=wayland` / `OZONE_PLATFORM=wayland`) unless
// `BASALT_BENCH_WAYLAND=1` is set.
if (env.DISPLAY && env.BASALT_BENCH_WAYLAND !== "1") {
  env.ELECTRON_OZONE_PLATFORM_HINT = "x11";
  env.OZONE_PLATFORM = "x11";
  env.XDG_SESSION_TYPE = "x11";
} else {
  env.WAYLAND_DISPLAY = env.WAYLAND_DISPLAY ?? "wayland-1";
  env.XDG_SESSION_TYPE = env.XDG_SESSION_TYPE ?? "wayland";
  env.ELECTRON_OZONE_PLATFORM_HINT =
    env.ELECTRON_OZONE_PLATFORM_HINT ?? "wayland";
}

const watchedPath = watchedReportPath(reportFile, env);
let beforeMtimeMs = 0;
try {
  beforeMtimeMs = statSync(watchedPath).mtimeMs;
} catch {}

const args = [
  resolve(root, "scripts/bench/memory-attribution.ts"),
  "--vault", vault,
  "--label", label,
  "--binary", binary,
  "--arg", "--no-sandbox",
  "--arg", `--remote-debugging-port=${port}`,
  "--port", String(port),
  ...(env.WAYLAND_DISPLAY ? ["--env", `WAYLAND_DISPLAY=${env.WAYLAND_DISPLAY}`] : []),
  ...(env.XDG_SESSION_TYPE ? ["--env", `XDG_SESSION_TYPE=${env.XDG_SESSION_TYPE}`] : []),
  ...(env.OZONE_PLATFORM ? ["--env", `OZONE_PLATFORM=${env.OZONE_PLATFORM}`] : []),
  "--env", `ELECTRON_OZONE_PLATFORM_HINT=${env.ELECTRON_OZONE_PLATFORM_HINT}`,
  "--bench", surface,
  ...tiers.flatMap((tier) => ["--tier", tier]),
  "--report-file", reportFile,
  "--out", out,
  "--wait-log", String.raw`^\[index\] complete$`,
  "--bench-timeout", String(timeout),
  "--phase-timeout", String(phaseTimeout),
];

const child = Bun.spawn([process.execPath, ...args], {
  env,
  stdout: "inherit",
  stderr: "inherit",
});
const code = await child.exited;
if (code !== 0) process.exit(code);

// Archive verbatim reports + manifest + run.json into `out`.
const reportsDir = resolve(shortTmp, "basalt-reports");
if (existsSync(reportsDir)) {
  const archivedReportsDir = join(out, "basalt-reports");
  mkdirSync(archivedReportsDir, { recursive: true });
  for (const name of readdirSync(reportsDir)) {
    if (name.endsWith(".md") || name.endsWith(".json")) {
      copyFileSync(join(reportsDir, name), join(archivedReportsDir, name));
    }
  }
}
if (existsSync(watchedPath)) {
  const stat = statSync(watchedPath);
  if (stat.mtimeMs > beforeMtimeMs) {
    const reportText = readFileSync(watchedPath, "utf8");
    copyFileSync(watchedPath, join(out, reportFile));
    if (manifest) {
      writeFileSync(join(out, VAULT_MANIFEST_FILE), serializeManifest(manifest));
    }
    const resultPath = join(
      out,
      label.replace(/[^a-z0-9_.-]+/gi, "-"),
      "result.json",
    );
    const recorded = readBenchValidity(resultPath);
    const environment = recorded?.environment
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
    const valid = environment.valid;
    const invalidReasons = environment.invalidReasons;
    if (!valid) {
      console.warn(
        `[prod-bench] warning: measurement invalid: ${invalidReasons.join("; ")}`,
      );
    }
    const runMeta = {
      surface,
      tiers,
      label,
      vault,
      port,
      watchedReportPath: watchedPath,
      reportSha256: createHash("sha256").update(reportText).digest("hex"),
      environment,
      valid,
      invalidReasons,
      ...(manifest
        ? {
            manifestSha256: createHash("sha256")
              .update(serializeManifest(manifest))
              .digest("hex"),
            vaultManifest: manifest,
          }
        : {}),
    };
    writeFileSync(join(out, "run.json"), `${JSON.stringify(runMeta, null, 2)}\n`);
  }
}

console.log(`[prod-bench] reports: ${reportsDir}`);
console.log(`[prod-bench] archive: ${out}`);
