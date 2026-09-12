#!/usr/bin/env bash
# One-command headless-Chromium harness runner (see docs/browser-repro-harness.md).
# Builds the scenario, serves it, drives Chromium, and scans `#repro-result`.
# Everything lives in this repo (no /tmp fixtures needed).
#
# Prereqs: bun, chromium (or CHROMIUM=/path/to/binary), python3.
#
# Usage:
#   ./tests/browser/run.sh                      # default scenario (repro.ts)
#   ENTRY=my-scenario ./tests/browser/run.sh    # another scenario file
#   CASE=dql-mid ./tests/browser/run.sh         # single case (repro matrix)
#   PORT=8899 BUDGET=30000 ./tests/browser/run.sh
set -euo pipefail

dir="$(cd "$(dirname "$0")" && pwd)"
entry="${ENTRY:-repro}"
port="${PORT:-8765}"
budget="${BUDGET:-60000}"
out="$(mktemp)"
html="${HTML:-index.html}"
chromium_bin="${CHROMIUM:-}"

if [[ -z "$chromium_bin" ]]; then
  for c in chromium chromium-browser google-chrome google-chrome-stable; do
    if command -v "$c" >/dev/null 2>&1; then chromium_bin="$c"; break; fi
  done
fi
if [[ -z "$chromium_bin" ]]; then
  echo "chromium not found (set CHROMIUM=/path/to/binary)" >&2
  exit 1
fi

bun build "$dir/${entry}.ts" \
  --outdir "$dir/dist" --target browser --format esm \
  --define 'import.meta.env.DEV=false' >/dev/null

python3 -m http.server "$port" --bind 127.0.0.1 --directory "$dir" >/dev/null 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
sleep 1

url="http://127.0.0.1:${port}/${html}"
if [[ -n "${CASE:-}" ]]; then
  url="${url}?case=${CASE}"
fi


timeout 70 "$chromium_bin" \
  --headless=new --no-sandbox --disable-gpu \
  --disable-background-networking --disable-component-update \
  --disable-default-apps --no-first-run \
  --enable-logging=stderr --v=0 \
  --virtual-time-budget="$budget" \
  --dump-dom "$url" >"$out" 2>/dev/null

bun "$dir/scan.ts" "$out"