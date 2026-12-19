/**
 * Manifest schema and helpers for prompt-parity captures.
 *
 * A manifest is self-describing: build/git metadata, fixture fingerprint and
 * every state's pinned environment, assertions and PNG hash. Comparison only
 * trusts these manifests, never loose image files.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface Meta {
  viteBench?: boolean;
  gitHead?: string | null;
  builtAt?: string;
  [key: string]: unknown;
}

export interface SeedManifest {
  openTabs: readonly string[];
  activeTab: string;
  recentFiles: readonly string[];
  templateRecents: readonly string[];
  pinnedCommands: readonly string[];
  commandRecents: readonly string[];
  templates: readonly string[];
  templateFolder: string;
  canvas: string;
}

export interface CaptureEnv {
  platform: string;
  arch: string;
  bunVersion: string;
  binary: string;
  binaryMeta: Meta;
  gitHead: string;
  gitDirty: boolean;
  vault: {
    primaryPath: string;
    secondaryPath: string;
    fileCount: number;
    sha256: string;
  };
  devicePixelRatio: 1;
  themeDefault: string;
  mediaDefault: string;
  /** Fixed mouse position used before/after states (hover states move to the row). */
  pointer?: { neutral: { x: number; y: number } };
  /** Deterministic workspace/search/template seed represented by the fixture. */
  seed?: SeedManifest;
}

export interface StateManifest {
  name: string;
  surface: string;
  selector: string;
  file: string;
  sha256: string;
  bytes: number;
  clip: { x: number; y: number; width: number; height: number };
  viewport: { width: number; height: number };
  scale: number;
  margin: number;
  theme: string;
  reducedMotion: boolean;
  query: string;
  rowCount: number;
  selectedIndex: number | null;
  selectedRow: {
    id: string;
    text: string;
    pinned: boolean;
    pinTogglePressed: boolean | null;
  } | null;
  selectedRowHeight: number | null;
  activeDescendant: string | null;
  scrollTop: number;
  visibleRowIds: string[];
  /** Last pointer position set by capture (neutral pin or hover-row center). */
  pointer?: { x: number; y: number } | null;
  assertions: Record<string, unknown>;
}

export interface PromptParityManifest {
  schema: 1;
  tool: "prompt-parity";
  tag: string;
  capturedAt: string;
  env: CaptureEnv;
  thresholds: {
    minSsim: number;
    maxChangedPct: number;
    diffTolerance: number;
  };
  calibration: { css: string } | null;
  states: StateManifest[];
}

export const DEFAULT_MIN_SSIM = 0.9999;
export const DEFAULT_MAX_CHANGED_PCT = 0.01;
export const DIFF_TOLERANCE = 3;

export function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function readBinaryMeta(binaryPath: string): Meta {
  const metaPath = path.resolve(binaryPath, "../resources/bench-meta.json");
  if (!existsSync(metaPath)) {
    throw new Error(
      `bench binary metadata missing: ${metaPath}; run \`bun run build:bench\` first`,
    );
  }
  const meta = JSON.parse(readFileSync(metaPath, "utf8")) as Meta;
  if (meta.viteBench !== true) {
    throw new Error(
      `binary at ${binaryPath} was not built with VITE_BENCH=1 (meta ${metaPath})`,
    );
  }
  return meta;
}

export function readManifest(fileOrDir: string): PromptParityManifest {
  const manifestPath = statSync(fileOrDir).isDirectory()
    ? path.join(fileOrDir, "manifest.json")
    : fileOrDir;
  if (!existsSync(manifestPath)) {
    throw new Error(`prompt-parity manifest missing: ${manifestPath}`);
  }
  const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as PromptParityManifest;
  if (parsed.schema !== 1 || parsed.tool !== "prompt-parity") {
    throw new Error(`not a prompt-parity v1 manifest: ${manifestPath}`);
  }
  if (!Array.isArray(parsed.states) || !parsed.env) {
    throw new Error(`malformed prompt-parity manifest: ${manifestPath}`);
  }
  return parsed;
}

export function writeManifest(outDir: string, manifest: PromptParityManifest): string {
  const manifestPath = path.join(outDir, "manifest.json");
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifestPath;
}

export function stateImagePath(manifestDir: string, state: StateManifest): string {
  return path.resolve(manifestDir, state.file);
}

export function relativeImagePath(file: string): string {
  return file.split(path.sep).join("/");
}

export function gitInfo(root: string): { head: string; dirty: boolean } {
  const head = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: root });
  const status = Bun.spawnSync(["git", "status", "--porcelain"], { cwd: root });
  if (head.exitCode !== 0) throw new Error("git rev-parse HEAD failed");
  return {
    head: head.stdout.toString("utf8").trim(),
    dirty: status.exitCode === 0 ? status.stdout.toString("utf8").trim().length > 0 : true,
  };
}
