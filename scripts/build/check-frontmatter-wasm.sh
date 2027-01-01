#!/usr/bin/env bash
# Freshness gate for the committed frontmatter WASM artifact (ADR-0140,
# decision 32): rebuild from the Rust sources and hash-compare against the
# committed bytes. A stale artifact fails; a fresh one passes.
#
# Read-only by default: the rebuild runs in a temporary mirror root, so the
# tracked .wasm file is never overwritten. Pass `--write` to rebuild the
# tracked artifact in place instead.
#
# Conditional so it never taxes JS-only work: without WASM_GATE_FORCE=1 the
# gate only runs when a frontmatter-relevant path changed in the working
# tree (staged, unstaged or untracked). CI's wasm-freshness workflow sets
# WASM_GATE_FORCE=1 and is itself path-filtered to Rust changes, so the
# committed state is gated there even with a clean tree.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

ARTIFACT="apps/desktop/src/renderer/features/editor/components/frontmatter.wasm"
RELEVANT_RE='^(crates/basalt-wasm/frontmatter-wasm/|crates/basalt-wasm/optimize\.sh$|crates/basalt-parser/|crates/basalt-types/|scripts/build/build-frontmatter-wasm\.sh$|scripts/build/check-frontmatter-wasm\.sh$|apps/desktop/src/renderer/features/editor/components/frontmatter\.wasm$|rust-toolchain\.toml$)'

WRITE=0
for arg in "$@"; do
  case "$arg" in
    --write) WRITE=1 ;;
    *)
      echo "usage: check-frontmatter-wasm.sh [--write]" >&2
      exit 2
      ;;
  esac
done

hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

if [ "$WRITE" = "1" ]; then
  bash scripts/build/build-frontmatter-wasm.sh
  echo "[wasm-gate] WROTE: $ARTIFACT rebuilt in place"
  exit 0
fi

if [ "${WASM_GATE_FORCE:-0}" != "1" ]; then
  changed=$({ git diff --name-only HEAD; git ls-files --others --exclude-standard; } | sort -u)
  if ! printf '%s\n' "$changed" | grep -Eq "$RELEVANT_RE"; then
    echo "[wasm-gate] no frontmatter Rust paths changed — skipping"
    exit 0
  fi
  echo "[wasm-gate] frontmatter Rust paths changed — verifying artifact freshness"
fi

before=$(hash_file "$ARTIFACT")

TEMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/basalt-frontmatter-check.XXXXXX")"
cleanup() {
  rm -rf "$TEMP_ROOT"
}
trap cleanup EXIT

# Mirror only the inputs the builder consumes so its output lands under
# $TEMP_ROOT and the real tracked artifact stays untouched.
mkdir -p "$TEMP_ROOT/crates/basalt-wasm" "$TEMP_ROOT/scripts/build"
cp -R "$ROOT/crates/basalt-wasm/frontmatter-wasm" \
  "$TEMP_ROOT/crates/basalt-wasm/frontmatter-wasm"
cp "$ROOT/crates/basalt-wasm/optimize.sh" \
  "$TEMP_ROOT/crates/basalt-wasm/optimize.sh"
cp -R "$ROOT/crates/basalt-parser" "$TEMP_ROOT/crates/basalt-parser"
cp -R "$ROOT/crates/basalt-types" "$TEMP_ROOT/crates/basalt-types"
rm -rf "$TEMP_ROOT/crates/basalt-wasm/frontmatter-wasm/target" \
  "$TEMP_ROOT/crates/basalt-parser/target" \
  "$TEMP_ROOT/crates/basalt-types/target"
cp "$ROOT/scripts/build/build-frontmatter-wasm.sh" \
  "$TEMP_ROOT/scripts/build/build-frontmatter-wasm.sh"
if [ -f "$ROOT/rust-toolchain.toml" ]; then
  cp "$ROOT/rust-toolchain.toml" "$TEMP_ROOT/rust-toolchain.toml"
fi

bash "$TEMP_ROOT/scripts/build/build-frontmatter-wasm.sh"
after=$(hash_file "$TEMP_ROOT/$ARTIFACT")

if [ "$before" != "$after" ]; then
  echo "[wasm-gate] FAIL: $ARTIFACT is stale (rebuilt bytes differ from committed bytes)" >&2
  echo "[wasm-gate] before: $before" >&2
  echo "[wasm-gate] after:  $after (tracked artifact was not modified)" >&2
  echo "[wasm-gate] run \`bash scripts/build/check-frontmatter-wasm.sh --write\` to update it" >&2
  exit 1
fi
echo "[wasm-gate] PASS: $ARTIFACT matches a fresh rebuild ($after)"
