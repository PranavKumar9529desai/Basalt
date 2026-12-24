#!/usr/bin/env node
/**
 * Rust write-lane raw-filesystem check (ADR-0152 / ADR-0143 amendment).
 *
 * Every note/path mutation in the Rust backend must route through the write
 * lane (`core/write_lane.rs`, `core/write_lane/**`) or its choke helpers
 * (`core/write_choke.rs`). Raw `std::fs::{write,remove_file,rename}` on vault
 * paths bypasses per-path locks, CAS, self-write markers, atomic rollback,
 * `VaultDb`, search, recovery, body cache and Base notifications.
 *
 * The scan strips comments, string/char literals, `#[cfg(...test...)]` items
 * and test/bench/example files before matching call expressions, so docs,
 * fixtures and tests never trigger it.
 *
 * `LEGACY_EXCEPTIONS` is deliberately exact-file and documented: those files
 * either write outside the vault (config/cache/generated code) or are the
 * already-tracked structural command callers that a later integration ticket
 * routes through `commit_delete`/`commit_rename`. Additions require a reason;
 * the plugin vault port is intentionally NOT listed (it must use the lane).
 *
 *   node scripts/checks/check-rust-write-lane.mjs [--root <dir>]
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

/** Sanctioned note-path mutation owners. */
const SANCTIONED = [
  "crates/basalt-napi/src/core/write_lane.rs",
  "crates/basalt-napi/src/core/write_lane/",
  "crates/basalt-napi/src/core/write_choke.rs",
];

/**
 * Exact existing callers that are not raw vault note mutations, or are legacy
 * structural command callers pending later write-lane integration tickets.
 */
export const LEGACY_EXCEPTIONS = new Map([
  [
    "crates/basalt-napi/src/commands/assets/save/pipeline.rs",
    "binary attachment reservation/write into the vault; not a note mutation",
  ],
  [
    "crates/basalt-napi/src/commands/bookmarks.rs",
    "legacy bookmarks JSON compatibility write; not a note path",
  ],
  [
    "crates/basalt-napi/src/commands/dev.rs",
    "developer benchmark report under the temp dir; outside the vault",
  ],
  [
    "crates/basalt-napi/src/commands/folders/move.rs",
    "legacy folder/attachment move caller; routed through the lane in a later ticket",
  ],
  [
    "crates/basalt-napi/src/commands/folders/rename.rs",
    "legacy folder/attachment rename caller; routed through the lane in a later ticket",
  ],
  [
    "crates/basalt-napi/src/commands/hotkeys.rs",
    "app hotkey config file outside the vault",
  ],
  [
    "crates/basalt-napi/src/commands/notes/rename.rs",
    "legacy first-party note rename move; link rewrites already use commit_batch",
  ],
  [
    "crates/basalt-napi/src/commands/notes/rename_attachments.rs",
    "attachment relocation assets; not note content",
  ],
  [
    "crates/basalt-napi/src/core/config.rs",
    "app config.json atomic quarantine outside vault notes",
  ],
  [
    "crates/basalt-napi/src/core/gpu_preference.rs",
    "derived GPU preference mirror outside vault notes",
  ],
  [
    "crates/basalt-napi/src/core/plugins/mod.rs",
    "wasmtime plugin cache config outside vault notes",
  ],
  [
    "crates/basalt-napi/src/core/plugins/ports/storage.rs",
    "plugin-scoped storage JSON, not vault notes",
  ],
  [
    "crates/basalt-napi/src/core/vault_dirs.rs",
    "new-vault bootstrap starter note before any session/write lane exists",
  ],
  [
    "crates/basalt-napi/src/core/workspace.rs",
    "workspace.redb corruption quarantine, not a note path",
  ],
  [
    "crates/basalt-napi/src/ipc/contract.rs",
    "generated TypeScript contract artifact, not a vault note",
  ],
  [
    "crates/basalt-search/src/search_state.rs",
    "Tantivy index directory rebuild swap, not vault notes",
  ],
  [
    "crates/basalt-types/src/bin/gen-asset-formats.rs",
    "generated asset-format code output, not vault notes",
  ],
  [
    "crates/basalt-vault/src/db.rs",
    "vault.redb cache recreation, not a note path",
  ],
]);

const RAW_CALL_RE =
  /(?<![\w:])(?:(?:std|tokio)::)?fs::(write|remove_file|rename|copy)\s*\(/g;

function normalizeRelative(root, file) {
  return path.relative(root, file).split(path.sep).join("/");
}

function isSanctioned(relative) {
  return SANCTIONED.some(
    (prefix) =>
      relative === prefix ||
      (prefix.endsWith("/") && relative.startsWith(prefix)),
  );
}

function isTestPath(relative) {
  const parts = relative.split("/");
  if (parts.some((part) => ["tests", "benches", "examples"].includes(part))) {
    return true;
  }
  const name = parts[parts.length - 1];
  return (
    name === "tests.rs" ||
    name === "test.rs" ||
    /_tests?\.rs$/.test(name) ||
    /^test_.*\.rs$/.test(name) ||
    name.endsWith("_probes.rs")
  );
}

function blankRange(chars, start, end) {
  for (let i = start; i < end && i < chars.length; i += 1) {
    if (chars[i] !== "\n") chars[i] = " ";
  }
}

function rawStringStart(text, index) {
  if (index > 0 && /[A-Za-z0-9_]/.test(text[index - 1])) return null;
  let prefix = 0;
  if (text[index] === "r") prefix = 1;
  else if (
    (text[index] === "b" || text[index] === "c") &&
    text[index + 1] === "r"
  ) {
    prefix = 2;
  } else {
    return null;
  }
  let cursor = index + prefix;
  let hashes = 0;
  while (text[cursor] === "#") {
    hashes += 1;
    cursor += 1;
  }
  if (text[cursor] !== '"') return null;
  return { quote: cursor, hashes };
}

/** Blank Rust comments and string/char literals, preserving offsets/newlines. */
export function stripRustNonCode(source) {
  const chars = source.split("");
  const n = source.length;
  let i = 0;
  while (i < n) {
    const c = source[i];
    const next = source[i + 1];

    if (c === "/" && next === "/") {
      let end = i + 2;
      while (end < n && source[end] !== "\n") end += 1;
      blankRange(chars, i, end);
      i = end;
      continue;
    }
    if (c === "/" && next === "*") {
      let depth = 1;
      let end = i + 2;
      while (end < n && depth > 0) {
        if (source[end] === "/" && source[end + 1] === "*") {
          depth += 1;
          end += 2;
        } else if (source[end] === "*" && source[end + 1] === "/") {
          depth -= 1;
          end += 2;
        } else {
          end += 1;
        }
      }
      blankRange(chars, i, end);
      i = end;
      continue;
    }

    const raw = rawStringStart(source, i);
    if (raw) {
      const closing = `"${"#".repeat(raw.hashes)}`;
      const closeAt = source.indexOf(closing, raw.quote + 1);
      const end = closeAt === -1 ? n : closeAt + closing.length;
      blankRange(chars, i, end);
      i = end;
      continue;
    }

    if (c === '"' || ((c === "b" || c === "c") && next === '"')) {
      const start = c === '"' ? i : i;
      let end = c === '"' ? i + 1 : i + 2;
      while (end < n) {
        if (source[end] === "\\") {
          end += 2;
        } else if (source[end] === '"') {
          end += 1;
          break;
        } else {
          end += 1;
        }
      }
      blankRange(chars, start, end);
      i = end;
      continue;
    }

    if (c === "'") {
      if (next === "\\") {
        let end = i + 2;
        while (end < n && source[end] !== "'" && source[end] !== "\n") end += 1;
        if (source[end] === "'") end += 1;
        blankRange(chars, i, end);
        i = end;
        continue;
      }
      if (source[i + 2] === "'") {
        blankRange(chars, i, i + 3);
        i += 3;
        continue;
      }
      if (next && !/[A-Za-z_]/.test(next)) {
        let end = i + 1;
        while (end < n && end < i + 12 && source[end] !== "'" && source[end] !== "\n") {
          end += 1;
        }
        if (source[end] === "'") {
          blankRange(chars, i, end + 1);
          i = end + 1;
          continue;
        }
      }
    }
    i += 1;
  }
  return chars.join("");
}

/** Blank `#[cfg(...test...)]` and `#[test]` attributed items, keeping lines. */
export function maskTestItems(stripped) {
  const chars = stripped.split("");
  const attrRe =
    /#\s*\[\s*(?:cfg\s*\(\s*[^[\]]*\btest\b[^[\]]*\)|(?:tokio::)?test)\s*\]/g;
  let match;
  while ((match = attrRe.exec(stripped))) {
    let cursor = attrRe.lastIndex;
    // Skip further attributes on the same item (e.g. #[path = "..."]).
    for (;;) {
      while (cursor < stripped.length && /\s/.test(stripped[cursor])) cursor += 1;
      if (stripped.startsWith("#[", cursor)) {
        const close = stripped.indexOf("]", cursor + 2);
        if (close === -1) break;
        cursor = close + 1;
      } else {
        break;
      }
    }
    let itemAt = cursor;
    while (
      itemAt < stripped.length &&
      stripped[itemAt] !== "{" &&
      stripped[itemAt] !== ";"
    ) {
      itemAt += 1;
    }
    if (itemAt >= stripped.length) break;
    let end;
    if (stripped[itemAt] === ";") {
      end = itemAt + 1;
    } else {
      let depth = 0;
      let k = itemAt;
      while (k < stripped.length) {
        if (stripped[k] === "{") depth += 1;
        else if (stripped[k] === "}") {
          depth -= 1;
          if (depth === 0) {
            k += 1;
            break;
          }
        }
        k += 1;
      }
      end = k;
    }
    blankRange(chars, match.index, end);
    attrRe.lastIndex = end;
  }
  return chars.join("");
}

function lineColumn(text, index) {
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < index; i += 1) {
    if (text[i] === "\n") {
      line += 1;
      lastNewline = i;
    }
  }
  return { line, column: index - lastNewline };
}

function walkRustFiles(directory, out = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (["target", "node_modules", ".git"].includes(entry.name)) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (["tests", "benches", "examples"].includes(entry.name)) continue;
      walkRustFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".rs")) {
      out.push(full);
    }
  }
  return out;
}

/** Return violations for a repository root. */
export function findRawFsMutations(root) {
  const crates = path.join(root, "crates");
  const violations = [];
  for (const file of walkRustFiles(crates)) {
    const relative = normalizeRelative(root, file);
    if (isSanctioned(relative)) continue;
    if (isTestPath(relative)) continue;
    if (LEGACY_EXCEPTIONS.has(relative)) continue;
    const source = readFileSync(file, "utf8");
    const stripped = stripRustNonCode(source);
    const code = maskTestItems(stripped);
    RAW_CALL_RE.lastIndex = 0;
    let match;
    while ((match = RAW_CALL_RE.exec(code))) {
      const { line, column } = lineColumn(code, match.index);
      violations.push({
        file: relative,
        line,
        column,
        api: match[0].replace(/\s*\($/, ""),
      });
    }
  }
  return violations;
}

function main(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") {
      root = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  const violations = findRawFsMutations(root);
  if (violations.length > 0) {
    console.error("check-rust-write-lane: FAILED");
    for (const violation of violations) {
      console.error(
        `  - ${violation.file}:${violation.line}:${violation.column}: raw ${violation.api}(...) outside the write lane; route note mutations through WriteState::commit / commit_batch / commit_delete / commit_rename`,
      );
    }
    process.exit(1);
  }
  console.log(
    `check-rust-write-lane: OK (${LEGACY_EXCEPTIONS.size} documented legacy exceptions, no raw fs note mutations outside lane/choke)`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2));
}
