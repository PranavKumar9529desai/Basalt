#!/usr/bin/env bash
# Regenerate Basalt's DataView conformance corpus from the pinned upstream checkout.
#
#   tools/dataview-conformance/generate.sh
#
# Requires: git, node, npm. Writes:
#   crates/basalt-tables/tests/dataview/queries.jsonl
#   crates/basalt-tables/tests/dataview/expressions.jsonl
#
# The upstream commit is pinned so the corpus is reproducible; bump DATAVIEW_SHA
# deliberately and re-bless the baseline afterwards.
set -euo pipefail

DATAVIEW_SHA="5ad0994ff384cbb797de382e7edff2388141b73a"
REPO_URL="https://github.com/blacksmithgu/obsidian-dataview"
CACHE_DIR="${DATAVIEW_CACHE:-$HOME/.cache/research/dataview-upstream}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT_DIR="$ROOT/crates/basalt-tables/tests/dataview"

if [ ! -d "$CACHE_DIR/.git" ]; then
    git clone "$REPO_URL" "$CACHE_DIR"
fi
git -C "$CACHE_DIR" fetch --depth 1 origin "$DATAVIEW_SHA" 2>/dev/null || true
git -C "$CACHE_DIR" checkout --quiet "$DATAVIEW_SHA"

if [ ! -d "$CACHE_DIR/node_modules" ]; then
    (cd "$CACHE_DIR" && npm ci --ignore-scripts --no-audit --no-fund)
fi

HARVEST="$CACHE_DIR/src/test/dataview-harvest.test.ts"
trap 'rm -f "$HARVEST"' EXIT
cp "$ROOT/tools/dataview-conformance/harvest.test.ts.tmpl" "$HARVEST"

mkdir -p "$OUT_DIR"
(cd "$CACHE_DIR" && OUT_DIR="$OUT_DIR" npx jest src/test/dataview-harvest.test.ts --runInBand)

echo "corpus written to $OUT_DIR"
