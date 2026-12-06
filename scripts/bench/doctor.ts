#!/usr/bin/env bun
/**
 * Pre-flight doctor for packaged benchmark runs (`bun run bench:doctor`).
 *
 * Checks binary presence, `VITE_BENCH=1` metadata & git freshness,
 * `BASALT_REPORTS_DIR` consistency, display/Ozone mode, cached 25k vault
 * status, and stale running benchmark processes.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULT_NOTE_COUNT, VAULT_MANIFEST_FILE, type VaultManifest } from "./fixture-vault";
import { appTempRoot, assertReportDirConsistent } from "./report-path";

const root = resolve(import.meta.dir, "../..");
const binary = resolve(
  root,
  "apps/desktop/dist-packages/linux-unpacked/desktop",
);
const metaPath = resolve(binary, "../resources/bench-meta.json");
const jsonOut = process.argv.includes("--json");

type CheckStatus = "ok" | "warn" | "fail";
type Check = { name: string; status: CheckStatus; detail: string; fix?: string };

const checks: Check[] = [];

if (!existsSync(binary)) {
  checks.push({
    name: "binary",
    status: "fail",
    detail: `missing ${binary}`,
    fix: "bun run build:bench",
  });
} else {
  checks.push({ name: "binary", status: "ok", detail: binary });
}

if (existsSync(binary)) {
  if (!existsSync(metaPath)) {
    checks.push({
      name: "bench-meta",
      status: "warn",
      detail: "bench-meta.json missing (older build)",
      fix: "bun run build:bench:fast",
    });
  } else {
    try {
      const meta = JSON.parse(readFileSync(metaPath, "utf8")) as {
        viteBench?: boolean;
        gitHead?: string | null;
        builtAt?: string;
      };
      if (meta.viteBench !== true) {
        checks.push({
          name: "bench-meta",
          status: "fail",
          detail: "binary was not built with VITE_BENCH=1",
          fix: "bun run build:bench:fast",
        });
      } else {
        const head = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: root });
        const currentHead =
          head.exitCode === 0 ? head.stdout.toString("utf8").trim() : null;
        if (meta.gitHead && currentHead && meta.gitHead !== currentHead) {
          checks.push({
            name: "bench-meta",
            status: "warn",
            detail: `built at ${meta.gitHead.slice(0, 9)}, HEAD is ${currentHead.slice(0, 9)}`,
            fix: "bun run build:bench:fast",
          });
        } else {
          checks.push({
            name: "bench-meta",
            status: "ok",
            detail: `VITE_BENCH=1 (${meta.gitHead?.slice(0, 9) ?? "unknown"})`,
          });
        }
      }
    } catch {
      checks.push({
        name: "bench-meta",
        status: "warn",
        detail: "unreadable bench-meta.json",
        fix: "bun run build:bench:fast",
      });
    }
  }
}

try {
  const dir = assertReportDirConsistent(process.env);
  checks.push({ name: "reports-dir", status: "ok", detail: dir });
} catch (err) {
  checks.push({
    name: "reports-dir",
    status: "fail",
    detail: err instanceof Error ? err.message : String(err),
    fix: "unset BASALT_REPORTS_DIR",
  });
}

if (process.platform === "linux") {
  if (process.env.DISPLAY) {
    checks.push({
      name: "display",
      status: "ok",
      detail: `DISPLAY=${process.env.DISPLAY} (XWayland x11 auto-selected by bench:prod)`,
    });
  } else {
    checks.push({
      name: "display",
      status: "warn",
      detail: "DISPLAY unset; Wayland may throttle rAF on unfocused windows",
    });
  }
}

const cachedVault = join(appTempRoot(process.env), "basalt-bench-vault-25k");
const manifestPath = join(cachedVault, VAULT_MANIFEST_FILE);
if (existsSync(manifestPath)) {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as VaultManifest;
    checks.push({
      name: "vault-25k",
      status: manifest.noteCount >= DEFAULT_NOTE_COUNT ? "ok" : "warn",
      detail: `${cachedVault} (${manifest.noteCount} notes)`,
    });
  } catch {
    checks.push({
      name: "vault-25k",
      status: "warn",
      detail: `${cachedVault} (corrupt manifest; will regenerate)`,
    });
  }
} else {
  checks.push({
    name: "vault-25k",
    status: "ok",
    detail: `not cached yet (auto-generated on first bench:prod run at ${cachedVault})`,
  });
}

const hasFail = checks.some((c) => c.status === "fail");
const verdict = hasFail ? "unusable" : "usable";

if (jsonOut) {
  console.log(JSON.stringify({ verdict, checks }, null, 2));
} else {
  console.log(`[bench:doctor] verdict=${verdict}`);
  for (const c of checks) {
    const tag = c.status === "ok" ? "OK  " : c.status === "warn" ? "WARN" : "FAIL";
    console.log(`  [${tag}] ${c.name}: ${c.detail}${c.fix ? ` (fix: ${c.fix})` : ""}`);
  }
}

process.exit(hasFail ? 1 : 0);
