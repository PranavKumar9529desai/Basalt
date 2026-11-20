#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

OUT_DIR="$ROOT_DIR/target/benchmarks"
mkdir -p "$OUT_DIR"

VAULT_1K="/home/pranav/Documents/obsidian"
VAULT_25K="/home/pranav/Documents/temp_vault_1"

echo "=== 1. Building Release Binaries ==="
echo "Building backend vault_profile..."
cargo build --release --example vault_profile -p basalt-vault

echo "Building bench-enabled production desktop binary (VITE_BENCH=1)..."
cd "$ROOT_DIR"
VITE_BENCH=1 bun run build:app

DESKTOP_BIN="$ROOT_DIR/node_modules/.bin/electron"
DESKTOP_APP="$ROOT_DIR/apps/desktop"
if [[ ! -f "$DESKTOP_BIN" ]]; then
    echo "Error: $DESKTOP_BIN not found — run bun install first."
    exit 1
fi

echo "=== 2. Running Standalone Backend Compute Benchmarks ==="
echo "Running backend profile on 1k vault ($VAULT_1K)..."
"$ROOT_DIR/target/release/examples/vault_profile" "$VAULT_1K" > "$OUT_DIR/backend-1k.json"

echo "Running backend profile on 25k vault ($VAULT_25K)..."
"$ROOT_DIR/target/release/examples/vault_profile" "$VAULT_25K" > "$OUT_DIR/backend-25k.json"

echo "=== 3. Running Full Desktop Runtime Benchmarks (Electron + Chromium) ==="
rm -rf /tmp/basalt-reports
mkdir -p /tmp/basalt-reports

echo "Running 1k desktop benchmark..."
BASALT_VAULT_PATH="$VAULT_1K" BASALT_BENCH_AUTO="all" BASALT_DEV_CONSOLE=1 \
    python3 "$SCRIPT_DIR/sample_memory.py" -o "$OUT_DIR/desktop-1k-mem.json" "$DESKTOP_BIN" "$DESKTOP_APP"

if [[ -f /tmp/basalt-reports/tti-report.md ]]; then
    cp /tmp/basalt-reports/tti-report.md "$OUT_DIR/desktop-1k-tti.md"
fi
if [[ -f /tmp/basalt-reports/benchmarks-summary.json ]]; then
    cp /tmp/basalt-reports/benchmarks-summary.json "$OUT_DIR/desktop-1k-surfaces.json"
fi

rm -rf /tmp/basalt-reports
mkdir -p /tmp/basalt-reports

echo "Running 25k desktop benchmark..."
BASALT_VAULT_PATH="$VAULT_25K" BASALT_BENCH_AUTO="all" BASALT_DEV_CONSOLE=1 \
    python3 "$SCRIPT_DIR/sample_memory.py" -o "$OUT_DIR/desktop-25k-mem.json" "$DESKTOP_BIN" "$DESKTOP_APP"

if [[ -f /tmp/basalt-reports/tti-report.md ]]; then
    cp /tmp/basalt-reports/tti-report.md "$OUT_DIR/desktop-25k-tti.md"
fi
if [[ -f /tmp/basalt-reports/benchmarks-summary.json ]]; then
    cp /tmp/basalt-reports/benchmarks-summary.json "$OUT_DIR/desktop-25k-surfaces.json"
fi

echo "=== Benchmarks Finished Successfully ==="
echo "Artifacts written to $OUT_DIR"
