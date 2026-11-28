/**
 * Deterministic fixture-vault generator for the `editor-isolation` surface.
 *
 * The same note count always produces the same file names and bytes, so a
 * manifest hash taken from two freshly generated vaults is identical. No wall
 * clock, absolute path or host state enters a generated note or its manifest.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_NOTE_COUNT = 25_000;
export const VAULT_MANIFEST_FILE = "vault-manifest.json";

export type VaultManifest = {
  version: 1;
  noteCount: number;
  totalBytes: number;
  sha256: string;
};

const WORDS = [
  "anchor",
  "basalt",
  "callout",
  "context",
  "durable",
  "editor",
  "evidence",
  "fixture",
  "graph",
  "index",
  "keystroke",
  "layout",
  "manifest",
  "note",
  "preview",
  "range",
  "rebuild",
  "seed",
  "stable",
  "vault",
] as const;

/** 32-bit multiplicative mix — a fixed function of (index, salt). */
function word(index: number, salt: number): string {
  const mixed = Math.imul(index + 1, 2654435761) ^ Math.imul(salt + 1, 40503);
  return WORDS[(mixed >>> 0) % WORDS.length]!;
}

export function noteName(index: number): string {
  return `Bench Note ${String(index + 1).padStart(5, "0")}.md`;
}

/** Bytes of one fixture note; `noteCount` keeps the generated link in-vault. */
export function noteContent(index: number, noteCount = DEFAULT_NOTE_COUNT): string {
  const id = String(index + 1).padStart(5, "0");
  const next = noteName((index + 1) % noteCount).replace(/\.md$/, "");
  const slice = (index % 12) + 1;
  const line = (salt: number) =>
    `${word(index, salt)} ${word(index + 3, salt)} ${word(index + 7, salt)} ${word(index + 11, salt)}.`;
  return [
    "---",
    "bench: fixture",
    `id: ${id}`,
    "---",
    "",
    `# Bench Note ${id}`,
    "",
    line(0),
    "",
    line(1),
    "",
    `> [!note] Callout ${id}`,
    `> ${line(2)}`,
    "",
    `Tags: #bench #slice-${slice} [[${next}]]`,
    "",
  ].join("\n");
}

/** Stable bytes for a manifest, with a fixed key order and trailing newline. */
export function serializeManifest(manifest: VaultManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Write `noteCount` fixture notes into `vaultDir` and return their manifest.
 * Stale fixture notes are removed first, so regenerating in place is identical
 * to generating into a fresh directory.
 */
export function generateFixtureVault(
  vaultDir: string,
  noteCount = DEFAULT_NOTE_COUNT,
): VaultManifest {
  mkdirSync(vaultDir, { recursive: true });
  for (const entry of readdirSync(vaultDir)) {
    if (entry.startsWith("Bench Note ") && entry.endsWith(".md")) {
      rmSync(join(vaultDir, entry), { force: true });
    }
  }
  const digest = createHash("sha256");
  let totalBytes = 0;
  for (let i = 0; i < noteCount; i++) {
    const name = noteName(i);
    const bytes = Buffer.from(noteContent(i, noteCount), "utf8");
    writeFileSync(join(vaultDir, name), bytes);
    digest.update(name);
    digest.update("\0");
    digest.update(String(bytes.length));
    digest.update("\0");
    digest.update(bytes);
    digest.update("\n");
    totalBytes += bytes.length;
  }
  return {
    version: 1,
    noteCount,
    totalBytes,
    sha256: digest.digest("hex"),
  };
}
