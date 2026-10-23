# Editor layout probe — dispatch vs frame, by content shape

- timestamp: 2026-10-23T07:51:00.727Z
- frame budget: 16.67ms
- "frame" spans dispatch + the next rAF, so CM measure/layout land inside it

| shape | sizeKB | dispatch p50 | dispatch p95 | frame p50 | frame p95 | measures/keystroke | builds/keystroke | widgets/keystroke | frame timeouts |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| blocks | 100.0 | 2.70 | 5.10 | 15.10 | 73.60 | 8.23 | 0.30 | 311.70 | 0 |
| blocks | 256.0 | 4.10 | 23.10 | 25.00 | 88.30 | 8.77 | 0.27 | 543.33 | 0 |
| blocks | 500.0 | 3.90 | 25.10 | 26.70 | 115.10 | 9.17 | 0.27 | 648.67 | 0 |
| blocks | 1024.0 | 5.50 | 6.90 | 16.20 | 157.90 | 8.47 | 0.23 | 1185.67 | 0 |
| dql | 100.0 | 3.20 | 4.10 | 17.10 | 18.30 | 9.57 | 1.03 | 1680.20 | 0 |
| dql | 256.0 | 6.90 | 8.30 | 10.90 | 43.50 | 7.63 | 0.43 | 1803.10 | 0 |
| dql | 500.0 | 9.30 | 14.80 | 16.10 | 67.50 | 7.40 | 0.13 | 1083.60 | 0 |
| dql | 1024.0 | 20.30 | 30.90 | 25.50 | 152.30 | 8.40 | 0.07 | 1109.60 | 0 |

## What changed

`buildPreviewState` no longer returns `Decoration.none` when
`ensureSyntaxTree` misses its budget. It walks the tree that exists
(`syntaxTree(state)`), drops every range at/after the parse frontier
(`makeCollector(limit)`), and reports `complete: false` so the idle scheduler
keeps extending coverage. Test seam: optional `budgetOverrideMs` +
`tests/preview/partial-tree.test.ts`.

Verified: `packages/editor` 553/553 tests pass.

## Before → after (same probe, same sizes)

| shape | size | dispatch p50/p95 (before) | dispatch p50/p95 (after) | frame p95 (before) | frame p95 (after) | widgets/ks (before) | widgets/ks (after) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| blocks | 500 KB | 2.3 / 24.8 | 3.9 / 25.1 | 29.5 | **115.1** | **0** | 649 |
| blocks | 1 MB | 2.0 / 2.6 | 5.5 / 6.9 | 24.1 | **157.9** | **0** | 1 186 |
| dql | 500 KB | 9.8 / 14.0 | 9.3 / 14.8 | 84.6 | 67.5 | 2 438 | 1 084 |
| dql | 1 MB | 18.4 / 20.0 | 20.3 / 30.9 | 138.4 | 152.3 | 1 110 | 1 110 |

## Interpretation

- Correctness cliff closed: 500 KB / 1 MB documents now render live preview
  (worse before: zero widgets, raw markdown).
- Jank moved, not gone: a partial walk at these sizes re-constructs 650–1,900
  block widgets per idle pass, so a single pass still costs ~100 ms+ and the
  frame tail got worse (the old code spent its time failing to parse instead).
- Next lever is per-pass work, not correctness: budget the walk (bounded nodes
  per idle pass, resuming next tick) and reuse widget instances across passes
  so a pass is lookups rather than allocations.
