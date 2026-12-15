#!/usr/bin/env bash
# Freshness gate for the committed frontmatter WASM artifact (ADR-0140,
# decision 32): rebuild from the Rust sources and hash-compare against the
# committed bytes. A stale artifact fails; a fresh one passes.
#
# Conditional so it never taxes JS-only work: without WASM_GATE_FORCE=1 the
# gate only runs when a frontmatter-relevant path changed in the working
# tree (staged, unstaged or untracked). CI's wasm-freshness workflow sets
# WASM_GATE_FORCE=1 and is itself path-filtered to Rust changes, so the
# committed state is gated there even with a clean tree.
#
# On mismatch the freshly built artifact is left in place next to the
# failure message — commit it (`bun run build:wasm:frontmatter` output) and
# re-run.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

ARTIFACT="apps/desktop/src/renderer/features/editor/components/frontmatter.wasm"
RELEVANT_RE='^(crates/basalt-wasm/frontmatter-wasm/|crates/basalt-wasm/optimize\.sh$|crates/basalt-parser/|crates/basalt-types/|scripts/build/build-frontmatter-wasm\.sh$|scripts/build/check-frontmatter-wasm\.sh$|apps/desktop/src/renderer/features/editor/components/frontmatter\.wasm$|rust-toolchain\.toml$)'

hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

if [ "${WASM_GATE_FORCE:-0}" != "1" ]; then
  changed=$({ git diff --name-only HEAD; git ls-files --others --exclude-standard; } | sort -u)
  if ! printf '%s\n' "$changed" | grep -Eq "$RELEVANT_RE"; then
    echo "[wasm-gate] no frontmatter Rust paths changed — skipping"
    exit 0
  fi
  echo "[wasm-gate] frontmatter Rust paths changed — verifying artifact freshness"
fi

before=$(hash_file "$ARTIFACT")
bash scripts/build/build-frontmatter-wasm.sh
after=$(hash_file "$ARTIFACT")

if [ "$before" != "$after" ]; then
  echo "[wasm-gate] FAIL: $ARTIFACT is stale (rebuilt bytes differ from committed bytes)" >&2
  echo "[wasm-gate] before: $before" >&2
  echo "[wasm-gate] after:  $after (rebuilt in place — commit the artifact and re-run)" >&2
  exit 1
fi
echo "[wasm-gate] PASS: $ARTIFACT matches a fresh rebuild ($after)"
