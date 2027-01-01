import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { isPidAlive } from "./runtime";

export interface DevInstanceMarker {
  id: string;
  pgid: number;
  wrapperPid: number;
  electronPid?: number;
  vitePid?: number;
  cdpPort: number;
  vitePort: number;
  worktree: string;
  sourceVault: string | null;
  vaultCopy: string | null;
  runtimeDir: string;
  artifactDir: string;
  startedAt: string;
}

export function findWorktreeRoot(startDir: string = process.cwd()): string {
  let current = path.resolve(startDir);
  while (true) {
    if (fs.existsSync(path.join(current, ".git"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return path.resolve(startDir);
}

export function getBasaltDir(worktreeRoot: string): string {
  return path.join(worktreeRoot, ".basalt");
}

export function getInstancesDir(worktreeRoot: string): string {
  return path.join(getBasaltDir(worktreeRoot), "instances");
}

export function getArtifactsDir(worktreeRoot: string, id: string): string {
  return path.join(getBasaltDir(worktreeRoot), "artifacts", id);
}

export function resolveArtifactPath(filenameOrSubpath: string, worktreeRoot?: string): string {
  const root = findWorktreeRoot(worktreeRoot);
  const { marker } = resolveActiveInstance(root);
  const cleanName = filenameOrSubpath.replace(/^\/+/, "");
  if (marker && marker.artifactDir) {
    return path.join(marker.artifactDir, cleanName);
  }
  const prefix = cleanName.startsWith("basalt-") ? "" : "basalt-";
  return path.join("/tmp", `${prefix}${cleanName}`);
}

export function getDevInstanceMarkerPath(worktreeRoot: string, id: string): string {
  return path.join(getInstancesDir(worktreeRoot), `${id}.json`);
}

export function getDevInstanceLogPath(worktreeRoot: string, id: string): string {
  return path.join(getInstancesDir(worktreeRoot), `${id}.log`);
}

export function getBaseDevRuntimeDir(id: string): string {
  const home = os.homedir();
  return path.join(home, ".local", "share", "basalt-dev", id);
}

export function writeDevInstanceMarker(marker: DevInstanceMarker): void {
  const dir = getInstancesDir(marker.worktree);
  fs.mkdirSync(dir, { recursive: true });
  const markerPath = getDevInstanceMarkerPath(marker.worktree, marker.id);
  fs.writeFileSync(markerPath, JSON.stringify(marker, null, 2), "utf-8");
}

export function readDevInstanceMarker(
  worktreeRoot: string,
  id: string,
): DevInstanceMarker | null {
  const markerPath = getDevInstanceMarkerPath(worktreeRoot, id);
  try {
    if (!fs.existsSync(markerPath)) return null;
    const content = fs.readFileSync(markerPath, "utf-8");
    const parsed = JSON.parse(content) as Partial<DevInstanceMarker>;
    if (
      typeof parsed.id === "string" &&
      typeof parsed.cdpPort === "number" &&
      typeof parsed.vitePort === "number" &&
      typeof parsed.worktree === "string"
    ) {
      return parsed as DevInstanceMarker;
    }
  } catch {
    // Ignore invalid JSON or read errors
  }
  return null;
}

export function removeDevInstanceMarker(worktreeRoot: string, id: string): boolean {
  const markerPath = getDevInstanceMarkerPath(worktreeRoot, id);
  try {
    if (!fs.existsSync(markerPath)) return false;
    fs.unlinkSync(markerPath);
    return true;
  } catch {
    return false;
  }
}

export function listAllDevInstanceMarkers(worktreeRoot: string): DevInstanceMarker[] {
  const dir = getInstancesDir(worktreeRoot);
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir);
  const markers: DevInstanceMarker[] = [];
  for (const entry of entries) {
    if (entry.endsWith(".json")) {
      const id = path.parse(entry).name;
      const marker = readDevInstanceMarker(worktreeRoot, id);
      if (marker) {
        markers.push(marker);
      }
    }
  }
  return markers;
}

export function listActiveDevInstances(worktreeRoot: string): {
  active: DevInstanceMarker[];
  stale: DevInstanceMarker[];
} {
  const all = listAllDevInstanceMarkers(worktreeRoot);
  const active: DevInstanceMarker[] = [];
  const stale: DevInstanceMarker[] = [];

  for (const marker of all) {
    const alive =
      (marker.electronPid && isPidAlive(marker.electronPid)) ||
      (marker.wrapperPid && isPidAlive(marker.wrapperPid)) ||
      (marker.pgid && isPidAlive(Math.abs(marker.pgid)));
    if (alive) {
      active.push(marker);
    } else {
      stale.push(marker);
    }
  }

  return { active, stale };
}

export function resolveActiveInstance(
  worktreeRoot: string,
  explicitId?: string,
): { marker: DevInstanceMarker | null; error?: string } {
  if (explicitId) {
    const marker = readDevInstanceMarker(worktreeRoot, explicitId);
    if (!marker) {
      return {
        marker: null,
        error: `Dev instance "${explicitId}" not found in ${worktreeRoot}. Run "bun run agent:dev" to start one.`,
      };
    }
    const alive =
      (marker.electronPid && isPidAlive(marker.electronPid)) ||
      (marker.wrapperPid && isPidAlive(marker.wrapperPid)) ||
      (marker.pgid && isPidAlive(Math.abs(marker.pgid)));
    if (!alive) {
      return {
        marker: null,
        error: `Dev instance "${explicitId}" is no longer running (stale marker).`,
      };
    }
    return { marker };
  }

  const { active, stale } = listActiveDevInstances(worktreeRoot);

  if (active.length === 1) {
    return { marker: active[0] };
  }
  if (active.length > 1) {
    const ids = active.map((m) => `"${m.id}" (port ${m.cdpPort})`).join(", ");
    return {
      marker: null,
      error: `Multiple active dev instances found: ${ids}. Disambiguate with --instance <id> or BASALT_INSTANCE_ID.`,
    };
  }
  if (stale.length > 0) {
    const ids = stale.map((s) => `"${s.id}"`).join(", ");
    return {
      marker: null,
      error: `Found stale dev instance marker(s) for ${ids}. Run "bun run agent:dev --prune" to clean them.`,
    };
  }

  return { marker: null };
}

export interface AgentPortResolutionInput {
  port: number;
  explicitPort?: number;
  envPort?: number;
  marker: DevInstanceMarker | null;
  worktree: string;
  explicitInstanceId?: string;
  defaultPort: number;
}

/**
 * How the CDP port was resolved, in doctor's voice: one source line, plus the
 * checked marker location when resolution fell back to the default port. The
 * priority mirrors `resolveAgentPort` in session.ts (explicit, env, marker,
 * default) so the report names the same source the connection used.
 */
export function agentPortResolutionLines(input: AgentPortResolutionInput): string[] {
  if (input.explicitPort) {
    return [`source        explicit --port ${input.port}`];
  }
  if (input.envPort) {
    return [`source        BASALT_CDP_PORT env (${input.port})`];
  }
  if (input.marker) {
    const pid = input.marker.electronPid ?? input.marker.wrapperPid;
    return [
      `source        marker instance "${input.marker.id}" (port ${input.marker.cdpPort}, pid ${pid})`,
    ];
  }
  const checked = input.explicitInstanceId
    ? getDevInstanceMarkerPath(input.worktree, input.explicitInstanceId)
    : `${getInstancesDir(input.worktree)}/`;
  return [
    `source        default port ${input.defaultPort} fallback (no marker instance resolved)`,
    `marker        checked ${checked} — none resolved`,
  ];
}

export async function isPortAvailable(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

export async function getAvailablePort(
  preferredPort?: number,
  host = "127.0.0.1",
): Promise<number> {
  if (preferredPort && (await isPortAvailable(preferredPort, host))) {
    return preferredPort;
  }
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, host, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Unable to obtain port from server address")));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

export function resolveDefaultSourceVault(): string | null {
  if (process.env.BASALT_DEV_SOURCE_VAULT) {
    const candidate = path.resolve(process.env.BASALT_DEV_SOURCE_VAULT);
    if (fs.existsSync(candidate)) return candidate;
  }
  const hostConfigPath = path.join(
    os.homedir(),
    ".local",
    "share",
    "com.basalt.desktop",
    "config.json",
  );
  try {
    if (fs.existsSync(hostConfigPath)) {
      const config = JSON.parse(fs.readFileSync(hostConfigPath, "utf-8")) as {
        last_vault?: string;
      };
      if (config.last_vault && fs.existsSync(config.last_vault)) {
        return config.last_vault;
      }
    }
  } catch {
    // Ignore read or parse errors
  }
  return null;
}

export async function copyVaultReflink(
  sourceVault: string,
  targetVault: string,
): Promise<void> {
  fs.mkdirSync(targetVault, { recursive: true });
  if (process.platform === "linux") {
    try {
      execFileSync("cp", ["-a", "--reflink=auto", `${sourceVault}/.`, targetVault], {
        stdio: "ignore",
      });
      return;
    } catch {
      // Fallback on non-btrfs or copy failure
    }
  }
  fs.cpSync(sourceVault, targetVault, { recursive: true });
}

export function writePrivateConfig(dataDir: string, vaultPath: string): void {
  const configDir = path.join(dataDir, "com.basalt.desktop");
  fs.mkdirSync(configDir, { recursive: true });
  const config = {
    last_vault: vaultPath,
    vaults: [
      {
        id: "dev-vault",
        path: vaultPath,
        name: path.basename(vaultPath) || "vault",
        last_opened: Math.floor(Date.now() / 1000),
      },
    ],
    settings: {},
  };
  fs.writeFileSync(
    path.join(configDir, "config.json"),
    JSON.stringify(config, null, 2),
    "utf-8",
  );
}

export function isWorktreeDirty(worktreePath: string): { dirty: boolean; output: string } {
  try {
    const output = execFileSync("git", ["status", "--porcelain"], {
      cwd: worktreePath,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return {
      dirty: output.length > 0,
      output,
    };
  } catch (err) {
    return {
      dirty: true,
      output: `[warning] Failed to check git status: ${String(err)}`,
    };
  }
}

export function listAllDevRuntimeDirs(): string[] {
  const baseDir = path.join(os.homedir(), ".local", "share", "basalt-dev");
  if (!fs.existsSync(baseDir)) return [];
  try {
    return fs
      .readdirSync(baseDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(baseDir, d.name));
  } catch {
    return [];
  }
}

export async function stopDevInstance(
  marker: DevInstanceMarker,
  options: { force?: boolean; keep?: boolean } = {},
): Promise<{ success: boolean; error?: string }> {
  // Check dirty worktree
  const { dirty, output } = isWorktreeDirty(marker.worktree);
  if (dirty && !options.force) {
    return {
      success: false,
      error:
        `Worktree ${marker.worktree} has uncommitted changes:\n${output}\n` +
        `Commit or stash your changes before stopping this instance, or pass --force to stop anyway.`,
    };
  }

  // Graceful shutdown: SIGTERM to electronPid
  if (marker.electronPid && isPidAlive(marker.electronPid)) {
    try {
      process.kill(marker.electronPid, "SIGTERM");
    } catch {
      // Ignore
    }
    // Wait up to 3s for graceful quit
    const start = Date.now();
    while (Date.now() - start < 3_000) {
      if (!isPidAlive(marker.electronPid)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  // Escalate to process group if still alive
  if (marker.pgid) {
    const pgid = Math.abs(marker.pgid);
    if (isPidAlive(pgid)) {
      try {
        process.kill(-pgid, "SIGTERM");
      } catch {
        // Ignore
      }
      await new Promise((r) => setTimeout(r, 500));
      if (isPidAlive(pgid)) {
        try {
          process.kill(-pgid, "SIGKILL");
        } catch {
          // Ignore
        }
      }
    }
  }

  // Ensure wrapper is dead
  if (marker.wrapperPid && isPidAlive(marker.wrapperPid)) {
    try {
      process.kill(marker.wrapperPid, "SIGKILL");
    } catch {
      // Ignore
    }
  }

  // Remove marker
  removeDevInstanceMarker(marker.worktree, marker.id);

  // Clean runtime directory unless --keep
  if (!options.keep && fs.existsSync(marker.runtimeDir)) {
    try {
      fs.rmSync(marker.runtimeDir, { recursive: true, force: true });
    } catch (err) {
      console.warn(`[instance] Failed to delete runtime dir ${marker.runtimeDir}:`, err);
    }
  }

  // Verify ports are released
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    const cdpFree = await isPortAvailable(marker.cdpPort);
    const viteFree = await isPortAvailable(marker.vitePort);
    if (cdpFree && viteFree) break;
    await new Promise((r) => setTimeout(r, 100));
  }

  return { success: true };
}

export interface GitProvenance {
  head: string | null;
  dirty: boolean;
  changes: string[];
  error?: string;
}

/** Git HEAD and working-tree state for doctor provenance. */
export function readGitProvenance(worktree: string): GitProvenance {
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: worktree,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const status = execFileSync("git", ["status", "--porcelain"], {
      cwd: worktree,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const changes = status
      .split("\n")
      .map((line) => line.trimEnd())
      .filter(Boolean);
    return { head, dirty: changes.length > 0, changes };
  } catch (error) {
    return {
      head: null,
      dirty: false,
      changes: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export interface FileProvenance {
  path: string;
  exists: boolean;
  bytes?: number;
  sha256?: string;
  mtimeMs?: number;
}

/** Hash and stat one artifact file, reporting absence instead of throwing. */
export function readFileProvenance(filePath: string): FileProvenance {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return { path: filePath, exists: false };
    }
    const bytes = fs.readFileSync(filePath);
    const stat = fs.statSync(filePath);
    return {
      path: filePath,
      exists: true,
      bytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      mtimeMs: stat.mtimeMs,
    };
  } catch {
    return { path: filePath, exists: false };
  }
}

export function findNewestFile(candidates: string[]): string | null {
  let best: { path: string; mtimeMs: number } | null = null;
  for (const candidate of candidates) {
    try {
      const stat = fs.statSync(candidate);
      if (!stat.isFile()) continue;
      if (!best || stat.mtimeMs > best.mtimeMs) {
        best = { path: candidate, mtimeMs: stat.mtimeMs };
      }
    } catch {
      // Missing candidate.
    }
  }
  return best?.path ?? null;
}

export function devAddonCandidates(worktree: string): string[] {
  return [
    path.join(worktree, "target", "release", "libbasalt.node"),
    path.join(worktree, "target", "release", "basalt.node"),
    path.join(worktree, "target", "debug", "libbasalt.node"),
    path.join(worktree, "target", "debug", "basalt.node"),
  ];
}

/** Parse the core's `[Core] addon <path>` log line from a dev instance log. */
export function readLoadedAddonFromLog(logPath: string): string | null {
  try {
    if (!fs.existsSync(logPath)) return null;
    const text = fs.readFileSync(logPath, "utf8");
    const matches = [...text.matchAll(/^\[Core\] addon (.+)$/gm)];
    const last = matches[matches.length - 1];
    return last ? last[1]!.trim() : null;
  } catch {
    return null;
  }
}

export function resolveAddonProvenance(
  worktree: string,
  logPath?: string,
): { path: string | null; source: "log" | "worktree" | "none" } {
  if (logPath) {
    const fromLog = readLoadedAddonFromLog(logPath);
    if (fromLog) return { path: fromLog, source: "log" };
  }
  const newest = findNewestFile(devAddonCandidates(worktree));
  return newest ? { path: newest, source: "worktree" } : { path: null, source: "none" };
}

export const FRONTMATTER_WASM_RELATIVE =
  "apps/desktop/src/renderer/features/editor/components/frontmatter.wasm";

export function frontmatterWasmPath(worktree: string): string {
  return path.join(worktree, ...FRONTMATTER_WASM_RELATIVE.split("/"));
}

function newestMtimeIn(target: string): { path: string; mtimeMs: number } | null {
  let best: { path: string; mtimeMs: number } | null = null;
  const visit = (entry: string) => {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(entry);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      if (path.basename(entry) === "target" || path.basename(entry) === "node_modules") {
        return;
      }
      for (const child of fs.readdirSync(entry)) visit(path.join(entry, child));
      return;
    }
    if (!stat.isFile()) return;
    if (!best || stat.mtimeMs > best.mtimeMs) {
      best = { path: entry, mtimeMs: stat.mtimeMs };
    }
  };
  visit(target);
  return best;
}

/** Newest frontmatter Rust input (source, optimizer script, build script). */
export function newestFrontmatterSource(
  worktree: string,
): { path: string; mtimeMs: number } | null {
  const roots = [
    path.join(worktree, "crates", "basalt-wasm", "frontmatter-wasm"),
    path.join(worktree, "crates", "basalt-wasm", "optimize.sh"),
    path.join(worktree, "crates", "basalt-parser"),
    path.join(worktree, "crates", "basalt-types"),
  ];
  let best: { path: string; mtimeMs: number } | null = null;
  for (const root of roots) {
    const candidate = newestMtimeIn(root);
    if (candidate && (!best || candidate.mtimeMs > best.mtimeMs)) best = candidate;
  }
  return best;
}

export interface WasmProvenance extends FileProvenance {
  stale: boolean;
  newestSource?: { path: string; mtimeMs: number };
}

const FRONTMATTER_RUST_PATHS = [
  "crates/basalt-wasm/frontmatter-wasm",
  "crates/basalt-wasm/optimize.sh",
  "crates/basalt-parser",
  "crates/basalt-types",
];

function gitLastCommitEpoch(worktree: string, paths: string[]): number | null {
  try {
    const out = execFileSync("git", ["log", "-1", "--format=%ct", "--", ...paths], {
      cwd: worktree,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (!out) return null;
    const value = Number(out);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function gitPathsDirty(worktree: string, paths: string[]): boolean {
  try {
    const out = execFileSync("git", ["status", "--porcelain", "--", ...paths], {
      cwd: worktree,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return out.length > 0;
  } catch {
    return false;
  }
}

export function readWasmProvenance(worktree: string): WasmProvenance {
  const wasmPath = frontmatterWasmPath(worktree);
  const file = readFileProvenance(wasmPath);
  const newest = newestFrontmatterSource(worktree);
  const wasmCommit = gitLastCommitEpoch(worktree, [FRONTMATTER_WASM_RELATIVE]);
  const rustCommit = gitLastCommitEpoch(worktree, FRONTMATTER_RUST_PATHS);
  let stale: boolean;
  if (wasmCommit !== null || rustCommit !== null) {
    stale = Boolean(
      file.exists &&
        (gitPathsDirty(worktree, [...FRONTMATTER_RUST_PATHS, FRONTMATTER_WASM_RELATIVE]) ||
          (rustCommit !== null && (wasmCommit === null || rustCommit > wasmCommit))),
    );
  } else {
    stale = Boolean(
      file.exists &&
        newest &&
        file.mtimeMs !== undefined &&
        newest.mtimeMs > file.mtimeMs,
    );
  }
  return {
    ...file,
    stale,
    ...(newest ? { newestSource: newest } : {}),
  };
}

export interface RustToolchainPin {
  channel?: string;
  targets: string[];
}

/** Read the pinned channel and targets from rust-toolchain.toml. */
export function readRustToolchainPin(worktree: string): RustToolchainPin {
  const file = path.join(worktree, "rust-toolchain.toml");
  try {
    if (!fs.existsSync(file)) return { targets: [] };
    const text = fs.readFileSync(file, "utf8");
    const channelMatch = /^\s*channel\s*=\s*"([^"]+)"/m.exec(text);
    const targetsMatch = /^\s*targets\s*=\s*\[([^\]]*)\]/m.exec(text);
    const targets = targetsMatch
      ? [...targetsMatch[1]!.matchAll(/"([^"]+)"/g)].map((match) => match[1]!)
      : [];
    return {
      ...(channelMatch ? { channel: channelMatch[1]! } : {}),
      targets,
    };
  } catch {
    return { targets: [] };
  }
}

export interface RustWasmTargetStatus {
  target: "wasm32-unknown-unknown";
  available: boolean;
  toolchain?: string;
  installed: string[];
  detail: string;
}

export type CommandRunner = (
  command: string,
  args: string[],
  options: { cwd?: string; encoding: "utf8"; stdio: ["ignore", "pipe", "ignore"] },
) => string;

/**
 * Check whether the pinned Rust toolchain has wasm32-unknown-unknown installed.
 * `runner` is an injection seam for tests; production uses execFileSync.
 */
export function readRustWasmTargetStatus(
  worktree: string,
  options: { runner?: CommandRunner } = {},
): RustWasmTargetStatus {
  const target = "wasm32-unknown-unknown" as const;
  const pin = readRustToolchainPin(worktree);
  const runner =
    options.runner ??
    ((command, args, opts) =>
      execFileSync(command, args, opts as Parameters<typeof execFileSync>[2]) as string);
  const args = ["target", "list", "--installed"];
  if (pin.channel) args.push("--toolchain", pin.channel);
  try {
    const output = runner("rustup", args, {
      cwd: worktree,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const installed = output
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const available = installed.includes(target);
    return {
      target,
      available,
      ...(pin.channel ? { toolchain: pin.channel } : {}),
      installed,
      detail: available
        ? "installed"
        : "missing — run: rustup target add wasm32-unknown-unknown" + (pin.channel ? ` --toolchain ${pin.channel}` : ""),
    };
  } catch (error) {
    return {
      target,
      available: false,
      ...(pin.channel ? { toolchain: pin.channel } : {}),
      installed: [],
      detail: `rustup unavailable: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export interface StaticProvenance {
  worktree: string;
  git: GitProvenance;
  addon: {
    path: string | null;
    source: "log" | "worktree" | "none";
    file: FileProvenance;
  };
  wasm: WasmProvenance;
  rustWasmTarget: RustWasmTargetStatus;
}

/** Collect worktree, git, addon, WASM and pinned-target provenance for doctor. */
export function collectStaticProvenance(
  worktree: string,
  options: { logPath?: string; runner?: CommandRunner } = {},
): StaticProvenance {
  const addonRef = resolveAddonProvenance(worktree, options.logPath);
  return {
    worktree,
    git: readGitProvenance(worktree),
    addon: {
      ...addonRef,
      file: addonRef.path
        ? readFileProvenance(addonRef.path)
        : { path: "", exists: false },
    },
    wasm: readWasmProvenance(worktree),
    rustWasmTarget: readRustWasmTargetStatus(worktree, { runner: options.runner }),
  };
}

export async function pruneDevInstances(
  worktreeRoot: string,
): Promise<{ cleanedMarkers: string[]; cleanedRuntimes: string[] }> {
  const cleanedMarkers: string[] = [];
  const cleanedRuntimes: string[] = [];

  const { stale, active } = listActiveDevInstances(worktreeRoot);
  for (const s of stale) {
    // Attempt kill if process group survived
    if (s.pgid) {
      try {
        process.kill(-Math.abs(s.pgid), "SIGKILL");
      } catch {
        // Ignore ESRCH / process group already gone
      }
    }
    removeDevInstanceMarker(s.worktree, s.id);
    cleanedMarkers.push(s.id);
  }

  // Active runtime directories
  const activeRuntimeDirs = new Set(active.map((a) => path.resolve(a.runtimeDir)));

  // Prune orphaned runtime directories
  const allRuntimes = listAllDevRuntimeDirs();
  for (const dir of allRuntimes) {
    const resolved = path.resolve(dir);
    if (!activeRuntimeDirs.has(resolved)) {
      try {
        fs.rmSync(resolved, { recursive: true, force: true });
        cleanedRuntimes.push(path.basename(dir));
      } catch {
        // Ignore
      }
    }
  }

  return { cleanedMarkers, cleanedRuntimes };
}
