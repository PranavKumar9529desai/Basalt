/**
 * Multi-file seeding for `vault_fixture`: nested markdown variants via
 * create_note + save_note, `.base` via save_base, and binary assets via
 * save_attachment_bytes + move_paths, all scoped under `_agent_fixtures/`.
 */
import {
  basename,
  dirname,
  isMarkdownPath,
  joinPath,
} from "@workspace/utils/pure";
import { expectSuccess, trashPaths } from "@workspace/platform";
import { getLiveEndpoints } from "../../session/liveEndpoints";

export const FIXTURE_DIR = "_agent_fixtures";

export type FixtureFileKind = "markdown" | "base" | "binary";

export interface ParsedFixtureFile {
  path: string;
  dir: string;
  baseName: string;
  kind: FixtureFileKind;
  content?: string;
  base64?: string;
}

export interface FixtureFileRecord {
  path: string;
  kind: FixtureFileKind;
  bytes: number;
  lines: number | null;
  chars: number | null;
  source: "text" | "base64" | "base";
}

export interface FixtureFilesContext {
  closePaths(paths: string[]): void;
  discardPath(path: string): void;
  seededPaths: Set<string>;
}

const INVALID_PATH_CHARS = /[<>:"|?*]/;

export function normalizeFixtureFilePath(raw: string): {
  path: string;
  dir: string;
  baseName: string;
} {
  if (typeof raw !== "string") {
    throw new Error("vault_fixture: every `files[].path` must be a string");
  }
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("vault_fixture: `files[].path` cannot be empty");
  if (trimmed.includes("\\")) {
    throw new Error(`vault_fixture: invalid fixture path "${raw}" (use forward slashes)`);
  }
  if (trimmed.startsWith("/") || trimmed.startsWith("~")) {
    throw new Error(`vault_fixture: fixture path "${raw}" must be relative`);
  }
  let relative = trimmed;
  const prefix = `${FIXTURE_DIR}/`;
  if (relative.startsWith(prefix)) relative = relative.slice(prefix.length);
  if (!relative || relative === FIXTURE_DIR) {
    throw new Error(`vault_fixture: fixture path "${raw}" must name a file under ${FIXTURE_DIR}/`);
  }
  const segments = relative.split("/");
  if (
    segments.some(
      (segment) => segment.length === 0 || segment === "." || segment === "..",
    )
  ) {
    throw new Error(`vault_fixture: invalid fixture path "${raw}"`);
  }
  if (relative.includes("\u0000") || INVALID_PATH_CHARS.test(relative)) {
    throw new Error(`vault_fixture: invalid characters in fixture path "${raw}"`);
  }
  const baseName = segments[segments.length - 1]!;
  if (!baseName.trim() || baseName.length > 255) {
    throw new Error(`vault_fixture: invalid fixture filename "${raw}"`);
  }
  const dir = [FIXTURE_DIR, ...segments.slice(0, -1)].join("/");
  return { path: [FIXTURE_DIR, ...segments].join("/"), dir, baseName };
}

function kindFor(baseName: string): FixtureFileKind {
  if (isMarkdownPath(baseName)) return "markdown";
  if (baseName.toLowerCase().endsWith(".base")) return "base";
  return "binary";
}

export function validateFixtureFiles(raw: unknown): ParsedFixtureFile[] {
  if (!Array.isArray(raw)) {
    throw new Error("vault_fixture: `files` must be an array");
  }
  const seen = new Set<string>();
  const parsed: ParsedFixtureFile[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error("vault_fixture: every `files` entry must be an object");
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.path !== "string") {
      throw new Error("vault_fixture: every `files` entry requires a string `path`");
    }
    if (record.content !== undefined && typeof record.content !== "string") {
      throw new Error(`vault_fixture: \`content\` for "${record.path}" must be a string`);
    }
    if (record.base64 !== undefined && typeof record.base64 !== "string") {
      throw new Error(`vault_fixture: \`base64\` for "${record.path}" must be a string`);
    }
    if (record.content !== undefined && record.base64 !== undefined) {
      throw new Error(
        `vault_fixture: "${record.path}" cannot set both \`content\` and \`base64\``,
      );
    }
    const normalized = normalizeFixtureFilePath(record.path);
    const kind = kindFor(normalized.baseName);
    if (kind !== "binary" && record.base64 !== undefined) {
      throw new Error(
        `vault_fixture: base64 is only supported for binary files (got "${record.path}")`,
      );
    }
    if (seen.has(normalized.path)) {
      throw new Error(`vault_fixture: duplicate fixture path "${normalized.path}"`);
    }
    seen.add(normalized.path);
    parsed.push({
      ...normalized,
      kind,
      content: record.content as string | undefined,
      base64: record.base64 as string | undefined,
    });
  }
  return parsed;
}

function decodeBase64(value: string, path: string): Uint8Array {
  const cleaned = value.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  let binary: string;
  try {
    binary = atob(cleaned);
  } catch {
    throw new Error(`vault_fixture: invalid base64 content for "${path}"`);
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function encodeText(value: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value);
  }
  const bytes = new Uint8Array(value.length);
  for (let index = 0; index < value.length; index += 1) {
    bytes[index] = value.charCodeAt(index) & 0xff;
  }
  return bytes;
}

async function ensureFolder(
  dirPath: string,
  ensured: Set<string>,
): Promise<void> {
  if (ensured.has(dirPath)) return;
  const endpoints = getLiveEndpoints();
  if (dirPath === FIXTURE_DIR) {
    try {
      await endpoints.queries
        .create_folder({ name: FIXTURE_DIR, parent: null })
        .then(expectSuccess);
    } catch {
      // Fixture folder already exists.
    }
    ensured.add(dirPath);
    return;
  }
  const parent = dirname(dirPath) || FIXTURE_DIR;
  await ensureFolder(parent, ensured);
  const name = basename(dirPath);
  try {
    await endpoints.queries
      .create_folder({ name, parent })
      .then(expectSuccess);
  } catch {
    // Nested fixture folder already exists.
  }
  ensured.add(dirPath);
}

async function clearStaleTarget(
  target: string,
  context: FixtureFilesContext,
): Promise<void> {
  context.closePaths([target]);
  context.discardPath(target);
  try {
    await trashPaths(getLiveEndpoints(), [target]);
  } catch {
    // Target may already be absent.
  }
}

export async function seedFixtureFiles(
  files: readonly ParsedFixtureFile[],
  context: FixtureFilesContext,
): Promise<FixtureFileRecord[]> {
  const endpoints = getLiveEndpoints();
  const ensured = new Set<string>();
  const records: FixtureFileRecord[] = [];
  for (const file of files) {
    await ensureFolder(file.dir, ensured);
    await clearStaleTarget(file.path, context);
    if (file.kind === "markdown") {
      const content = file.content ?? "";
      const created = await endpoints.queries
        .create_note({ name: file.baseName, parent: file.dir })
        .then(expectSuccess);
      const actualPath = created?.path ?? file.path;
      await endpoints.queries
        .save_note({ path: actualPath, content })
        .then(expectSuccess);
      context.seededPaths.add(actualPath);
      records.push({
        path: actualPath,
        kind: "markdown",
        bytes: encodeText(content).length,
        lines: content.split("\n").length,
        chars: content.length,
        source: "text",
      });
      continue;
    }
    if (file.kind === "base") {
      const content = file.content ?? "";
      const saved = await endpoints.queries
        .save_base({
          path: file.path,
          content,
          expected_rev: null,
          force: true,
        })
        .then(expectSuccess);
      const actualPath =
        saved && typeof saved === "object" && "path" in saved
          ? String((saved as { path: unknown }).path ?? file.path)
          : file.path;
      context.seededPaths.add(actualPath);
      records.push({
        path: actualPath,
        kind: "base",
        bytes: encodeText(content).length,
        lines: content.split("\n").length,
        chars: content.length,
        source: "base",
      });
      continue;
    }
    const bytes =
      file.base64 !== undefined
        ? decodeBase64(file.base64, file.path)
        : encodeText(file.content ?? "");
    const saved = await endpoints.bytes
      .save_attachment_bytes({ name: file.baseName, note_path: null }, bytes)
      .then(expectSuccess);
    const savedPath = String(saved?.path ?? "");
    if (!savedPath) {
      throw new Error(`vault_fixture: binary save returned no path for "${file.path}"`);
    }
    const savedName = saved?.name ?? basename(savedPath) ?? file.baseName;
    let actualPath = savedPath;
    const savedDir = dirname(savedPath);
    if (savedDir !== file.dir) {
      await endpoints.queries
        .move_paths({
          source_paths: [savedPath],
          destination_rel_path: file.dir,
        })
        .then(expectSuccess);
      actualPath = joinPath(file.dir, savedName);
    }
    context.seededPaths.add(actualPath);
    records.push({
      path: actualPath,
      kind: "binary",
      bytes: bytes.length,
      lines: null,
      chars: null,
      source: file.base64 !== undefined ? "base64" : "text",
    });
  }
  return records;
}
