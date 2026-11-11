# DataView conformance generator

Regenerates [`crates/basalt-tables/tests/dataview/`](../../crates/basalt-tables/tests/dataview)
from a pinned upstream DataView checkout.

```sh
tools/dataview-conformance/generate.sh
```

Requirements: `git`, `node`, `npm`. The checkout is cached at
`$DATAVIEW_CACHE` (default `~/.cache/research/dataview-upstream`).

## How it works

1. Clones `blacksmithgu/obsidian-dataview` and checks out the pinned commit in
   `generate.sh` (currently `5ad0994`, 2025-04-08, MIT).
2. `npm ci`, then copies `harvest.test.ts.tmpl` into
   `src/test/dataview-harvest.test.ts` and runs it under upstream's jest config.
3. The harvester:
   - extracts every literal DQL query from `parse.query.test.ts`, `docs/`, and
     `test-vault/`;
   - extracts every expression from `function/*.test.ts` and evaluates it with
     upstream's own `parseEval`, recording the DataView result in canonical
     JSON (this is why the corpus is a real oracle, not a transcription);
   - skips wall-clock-dependent expressions (`today`, `now`).
4. Writes `queries.jsonl` and `expressions.jsonl` into the corpus directory and
   deletes the temporary test file.

## Bumping upstream

Change `DATAVIEW_SHA` in `generate.sh`, regenerate, review the diff, then
re-bless:

```sh
BASALT_CONFORMANCE_BLESS=1 cargo test -p basalt-tables --test dataview_conformance
```

The test fails if `baseline.json`'s `dataview_commit` does not match the
constant in `dataview_conformance.rs`, so both must move together.
