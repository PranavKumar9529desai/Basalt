---
sidebar_position: 6
---

# Performance Architecture

Performance rules and the current measured system design live in
[`docs/conventions/performance-work.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/conventions/performance-work.md),
[`scripts/bench/README.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/scripts/bench/README.md),
and the committed archives under
[`docs/benchmarks/`](https://github.com/PranavKumar9529desai/Basalt/tree/main/docs/benchmarks).
Claims must come from those archives, not from this summary.

## Standing bar

- **Targets:** sub-16 ms typing feel, under 800 ms TTI, and under 150 ms search
  on 25,000-note vaults.
- **Evidence rule:** performance claims are evaluated at 25k notes only. Small
  vault and dev-build numbers are not evidence. A run becomes a baseline only
  when its full report folder is committed under `docs/benchmarks/`; archived
  numbers are never edited in place.
- **Paired scorecard:** a performance result publishes min–max ranges across at
  least two runs per side for all five per-keystroke metrics (dispatch p95,
  frame p95, builds per keystroke, ranges per keystroke, visited document bytes
  per keystroke). A result with at least one improved and one worsened metric is
  a **trade**, never an improvement claim. Thresholds, phases, sampling, and
  assertions are not edited to make a stage pass.
- **No Obsidian head-to-head** benchmark is committed in the repo yet, so this
  page makes no “N× faster than Obsidian” claim.

## Latest archived run (2026-12-26)

The latest snapshot is
[`final-main-post-remediation-25k`](https://github.com/PranavKumar9529desai/Basalt/tree/main/docs/benchmarks/2026-12-26-final-main-post-remediation-25k/)
on frozen code `820401fef` (issue #668): 25,000 generated notes, two runs per
surface, packaged bench build. Its verdict is **trade** against the previous
final archive (`2de6c5926`), with gate verdict unchanged:

| Surface (25k, packaged) | Final post-remediation measurement | Honest reading |
| --- | --- | --- |
| **TTI (webview)** | `680.40–1020.80 ms` (`r2` `680.40 ms`; `r1` included a `474.0 ms` hidden-window frame wait) | Mixed; only one of two runs is under the `<800 ms` target. The archive does not claim the target is met across runs. |
| **TTI (process, anchored)** | `602.70–935.70 ms` | Mixed; reported with the webview figure, not cherry-picked. |
| **Editor typing (`heavy-mixed`)** | 11 improved / 8 worsened / 25 mixed / 1 unchanged of 45 metric cells; dispatch p95 improved on 7/9 rows (2 mixed), 0 timeouts in both runs; structural cost worsened on 8 cells (ranges/key 3/9, docBytes/key 4/9, builds/key 1/9) | Trade, not an improvement claim. Several scenarios still exceed the 60 fps frame budget in the raw verdict. |
| **`get_vault_tree` IPC** | mean `7.46–7.50 ms`, p50 `6.7–7.0 ms`, p95 `13.7–13.9 ms` (payload `1,950,145 B`) | Worsened vs previous final (`6.10–7.15 ms` mean). |
| **`open_note_bundle` 1.59 MB** | mean `10.88–10.95 ms`, p50 `10.6–11.0 ms`, p95 `12.6–12.7 ms`; UTF-8 integrity passed | Worsened vs previous final (`8.97–9.67 ms` mean). |
| **`refreshVaultTree()` decode + install** | mean `51.35–51.94 ms`, p50 `48.6–48.9 ms`, p95 `73.8–75.1 ms` | Worsened vs previous final (`44.82–45.18 ms` mean). |
| **Heap after one refresh** | `29.11 MiB` before / `31.65 MiB` after; delta `+2.537 MiB` (`+10.77–10.83 KiB` after one extra refresh, no leak) | Before/after marginally lower than previous final; refresh delta slightly larger (`+2.529–2.533 MiB`). |
| **`note-open` / `warm-switch`** | Paired ranges worsened across almost every cell; `r1` hit ~2000 ms off-workspace hidden-window frame cadence and `r2` was slower than prior; warm-switch p95 `66.60–2003.80 ms` (1KB), `85.30–2005.50 ms` (100KB), `359.60–2004.00 ms` (1MB) | No improvement claim; no causal attribution is made without a reverted-side run. Harness flags these p95 rows over budget. |

The archive's own caveats apply: runs were launched off-workspace/unfocused on
XWayland with anti-throttling flags, hidden-window compositor pacing inflated
frame-wait phases, and all values are verbatim min–max ranges rather than a
single best run. Compare against live archives, not older faster rows from
different runs.

## Graph verification status

[`ADR-0148`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/spatial-views/0148-native-graph-session.md)
(native core-process graph session with Rayon physics and WebGL2 rendering) is
still **proposed** with cost claims pending: its Phase-1 release bench recorded
`13.57–13.95 ms/step` at 25k nodes (~180k edges) and `0.94 ms` at 1k, but the
final verification archive has not been committed. Under the ADR evidence rule,
that remains pending acceptance evidence, not a finished archive claim. A
2026-12-23 amendment restores multilevel ForceAtlas2 for `Clustered`/`Auto`
above the 5k-node threshold while keeping Classic Obsidian physics at or below
5k.

## Standing design constraints

- **Two-tier boot:** warm boot hydrates the disposable redb `VaultDb` cache and
  serves the pre-encoded tree while background work installs search and runs an
  mtime sync; cold boot walks the vault and runs fused indexing. The UI treats
  indexing completion as its settled state.
- **Rust owns compute and durable caches:** parsing/indexing, Tantivy search,
  DQL/Bases/task queries, graph sessions, write-lane CAS/persistence, and
  reusable caches stay in Rust. The renderer pulls and virtualizes; there is no
  generic frontend mirror cache.
- **Direct v5 wire:** binary `open_note_bundle` bodies, versioned columnar
  `VaultTreeIndex` decoding, and Rust-owned `(coreInstanceId, vaultEpoch)` event
  fencing keep data and invalidation off JSON-heavy paths.
- **Pull-on-visible data flow:** hidden and collapsed views issue no reads;
  visible views pull on mount and re-pull on targeted `app.events` topics
  (ADR-0140/0147/0153).
- **Imperative workspace + lazy leaves:** the workspace owns DOM geometry
  without React remounts; `ViewHost` mounts native `BasaltView` instances lazily
  on first visibility; heavy vendors stay out of the eager entry closure
  (`assertCleanEntryPreload`, `chunks.test.ts`). Vendor React islands are lazy
  and quarantined.
- **Measured editor work:** one CodeMirror 6 renderer serves live preview,
  reading, source, search preview, and PDF; viewport-bounded parsing,
  cached/window-scoped decorations, and list virtualization keep per-keystroke
  work independent of note length (ADR-0026/0120/0122/0123).

## Where to measure

Use the packaged harness and agent tooling — `bun run bench:doctor`,
`bun run bench:prod`, `bun run agent:doctor`, or the canonical
`editor-isolation` runner — instead of ad-hoc tracked scripts. Live reports go
to `$TMPDIR/basalt-reports` (set `TMPDIR` to a persistent directory when
needed); archive a complete folder under `docs/benchmarks/` and update the
snapshot table, following
[`docs/benchmarks/README.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/benchmarks/README.md).
For bottleneck diagnosis before proposing a stage, follow
[`docs/conventions/performance-work.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/conventions/performance-work.md)
and [`review-standards.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/conventions/review-standards.md).
