#!/usr/bin/env bash
# Binaryen post-process for a freshly built WASM cdylib. Both build scripts call
# this after `cargo build --profile wasm` and before copying the artifact into
# the renderer. The Binaryen version is pinned so a rebuild is reproducible.
set -euo pipefail

SRC=$1
if [ -z "$SRC" ] || [ ! -f "$SRC" ]; then
  echo "error: optimize.sh needs an existing .wasm path" >&2
  exit 1
fi

OUT="$SRC.opt.wasm"
# rustc emits sign-ext, nontrapping float-to-int, bulk memory and SIMD128 for
# this target; Binaryen must be told to accept them or validation fails.
bunx --package binaryen@132.0.0 wasm-opt \
  --enable-sign-ext --enable-mutable-globals --enable-bulk-memory \
  --enable-nontrapping-float-to-int --enable-simd \
  -Oz --strip-debug --strip-producers "$SRC" -o "$OUT"
mv "$OUT" "$SRC"
echo "Binaryen -Oz: $SRC ($(wc -c < "$SRC" | tr -d '[:space:]') bytes)"
