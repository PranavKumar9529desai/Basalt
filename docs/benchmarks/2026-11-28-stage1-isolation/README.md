# Stage 1 — 25k `editor-isolation` verification (2026-11-28)

Final verification of ticket #162 / spec #159 at integration tip `620454c7`
(`perf(editor): defer preview parse completion off the keystroke path`, with
#160 cached decorations and #161 deferred parse already merged). Reports in
this folder are verbatim harness copies; **no archived number was edited**.

## Premises

- Vault: `/tmp/opencode/basalt-bench-vault-t134` — present, 25,002 files, 119 MB.
- Dependencies: real `bun install --frozen-lockfile` (1,917 packages; no symlink).
- Binary: `bun run build:debug:quick:bench` followed by the canonical packaged
  bench build `bun run build:bench` (the quick build does not produce
  `dist-packages/linux-unpacked/desktop`, which the harness requires). Packaged
  `VITE_BENCH=1`, Electron 45.2.1 / Chrome 156, Linux x86_64, Wayland.
- Runs are sequential, 25k vault, `editor-isolation` only, `--port 9344`.

## Harness deviations (measurement logic unchanged)

1. `TMPDIR="$PWD/target/bench-reports-rN"` aborts before boot with Chromium
   `FATAL: Socket path too long: …/SingletonSocket` (the worktree path exceeds
   the Unix socket limit). Runs used `TMPDIR=/tmp/opencode/stage1-rN`.
2. The exact command then wrote a complete `bench-editor-isolation.md` but
   still timed out after 900 s: the harness waits for `benchmarks-summary.md`,
   which `editor-isolation` deliberately never writes (it writes its own
   unified report). A throwaway copy of the harness with **only** that watched
   path changed to `bench-editor-isolation.md` was used for reps r1–r4. No
   timing, sampling or assertion logic was altered; the copy was deleted.
3. r2 is **contaminated**: from `+suggestions` onward every row has frame
   timeouts (15/25, 60/60 or 60/25) and ~252–261 ms frame p95. It is archived
   as `bench-editor-isolation-r2-contaminated.md` and excluded from the gate
   ranges.
4. r4 produced only `tti-report.md`, no bench report. It is a failed run and is
   not archived as a benchmark.
5. r3 has early-variant warm-up outliers (`base:100KB` dispatch p95 37.10 ms /
   frame p95 87.60 ms, and elevated base:1MB/+syntax/+input rows), while its
   Stage-1-relevant rows match r1. It is retained and its outliers are shown
   unsmoothed in the ranges below.

Reps r1 and r3 are the two completed, timeout-free runs used for the verdict;
r2 and r4 are reported here rather than silently dropped.

## Min–max ranges across the two valid runs

Produced by `formatIsolationRunRanges()` in
`apps/desktop/src/renderer/shared/benchmarks/editorBench.ts` from the two
reports' summary rows (dispatch p95, frame p95, builds/key, ranges/key and
docBytes/key). Gate verdicts come from the harness, not this table.

| tier | phase | runs | dispatch p95 (ms) | frame p95 (ms) | builds/key | ranges/key | docBytes/key |
| --- | --- | ---: | --- | --- | --- | --- | --- |
| base:100KB | prose-type | 2 | 3.30–37.10 | 17.20–87.60 | 0.03–0.05 | 0.4–0.6 | 19–29 |
| base:1MB | prose-type | 2 | 10.00–24.20 | 17.30–34.20 | 0.00 | 0.0 | 0 |
| +syntax:100KB | prose-type | 2 | 2.60–3.10 | 17.00–17.10 | 0.00 | 0.0 | 0 |
| +syntax:1MB | prose-type | 2 | 10.10–21.80 | 17.00–30.60 | 0.00 | 0.0 | 0 |
| +input:100KB | prose-type | 2 | 2.80–3.10 | 17.10 | 0.00 | 0.0 | 0 |
| +input:1MB | prose-type | 2 | 9.20–19.10 | 17.10–27.70 | 0.00 | 0.0 | 0 |
| +live-preview:100KB | prose-type | 2 | 4.00–10.40 | 17.30–27.30 | 0.00 | 0.0 | 0 |
| +live-preview:1MB | prose-type | 2 | 11.80–15.80 | 17.30–20.90 | 0.04 | 48.2–48.5 | 2349–2353 |
| +suggestions:100KB | prose-type | 2 | 2.80 | 17.10 | 0.00 | 0.0 | 0 |
| +suggestions:1MB | prose-type | 2 | 8.80–12.90 | 17.10–17.20 | 0.00 | 0.0 | 0 |
| +links:100KB | prose-type | 2 | 2.30–8.80 | 17.10–22.10 | 0.00 | 0.0 | 0 |
| +links:1MB | prose-type | 2 | 8.30–12.70 | 17.10–19.70 | 0.00 | 0.0 | 0 |
| +block-widgets:100KB | prose-type | 2 | 1.70–2.40 | 17.20 | 0.00 | 0.0 | 0 |
| +block-widgets:1MB | prose-type | 2 | 10.40–10.70 | 16.90–17.20 | 0.00 | 0.0 | 0 |
| full:100KB | prose-type | 2 | 3.30–3.90 | 16.90–17.20 | 0.00–0.10 | 0.0–12.4 | 0–1380 |
| full:1MB | prose-type | 2 | 15.70–23.00 | 24.10–26.10 | 0.04 | 5.1 | 569 |

## Gate verdict (§13 of `docs/benchmark-stats.md`)

| Gate | Observed (best relevant row → worst relevant row) | Verdict |
| --- | --- | --- |
| Dispatch p95 **< 2.00 ms** (`editor-isolation`, prose-type) | `full:1MB` 15.70–23.00 ms; even the fastest row in either run is 1.70 ms (`+block-widgets:100KB`, r3) | **UNMET.** No variant reaches a 2 ms distribution; the 1 MB rows are 9–23 ms. |
| Frame p95 **≤ 16.67 ms** (`editor-isolation`, prose-type) | `full:1MB` 24.10–26.10 ms; `+live-preview:1MB` 17.30–20.90 ms; most 100 KB rows sit at the ~16.6–17.3 ms one-frame floor | **UNMET.** Every 1 MB tier exceeds 16.67 ms in both runs. |

No gate was weakened, relaxed or renegotiated. The 2 ms dispatch gate remains
unmet, as the spec anticipated (CodeMirror's own `LanguageState.apply` parse
work is a floor this stage does not remove).

## Did the dispatch floor move?

Yes, materially, against the immediately preceding snapshot
[`2026-11-27-editor-perf-after/`](../2026-11-27-editor-perf-after/) at p95:
`base:1MB` dispatch 23.10 → 10.00–24.20 ms, `+live-preview:1MB` 31.00 →
11.80–15.80 ms, `full:1MB` 45.00 → 15.70–23.00 ms; frame `+live-preview:1MB`
65.10 → 17.30–20.90 ms and `full:1MB` 51.50 → 24.10–26.10 ms. The structural
goal is visible: `+live-preview:1MB` rebuilds fell from ~1.04 builds/key to
0.04 builds/key, ranges/key from 1,470–2,583 (problem statement) to
48.2–48.5, and docBytes/key from 72–128 KB to 2,349–2,353. The gates are still
missed; this is a large improvement, not a pass.

## Lens probe (live isolated instance, not a gate)

`bun run agent:doctor --port 9222` → `usable`, 32 tools. Instance
`stage1-lens` was launched against the 25k vault with `agent:dev
--source-vault`; it booted and indexed (`[index] complete`) but exceeded the
60 s readiness marker timeout, so it was driven by explicit `--port 9222` and
stopped by process group afterwards.

`bun run agent:run --port 9222 scripts/agent/scenarios/editor-lens-probe.ts
--note "Bench Note 00001.md"` → **PASS editor.lens — 14 checks, 323 ms**,
including the new `perKeystroke` assertions. A direct `lens_state` read after
one real `Enter` keystroke reported `keystrokes=1`, `buildsPerKey=2`,
`rangesPerKey=198`, `docBytesPerKey=21876`, `docBytesVisited=21876`,
`ranges=198`, `builds=2`, with `domReuse=1` and `eqHitRate=1`.

## Static checks (no assertions relaxed)

- `bun run lint` — pass (one pre-existing `max-file-lines` warning on
  `controller.ts`; all gates OK).
- `cd apps/desktop && bun run typecheck` — pass.
- `bun run test` (4 workers) — **400 passed / 2 failed**. The documented
  `callout-ownership` flake did not appear. Failures:
  1. `deep-benchmark.test.ts > records finite frame >= dispatch timings and
     rebuildStats per keystroke`: `buildsPerKey` 0 vs `> 0` — a concurrency
     flake (passes at 1 worker / with `--no-file-parallelism`).
  2. `sash.test.tsx > resolves idle, hover and active from distinct roles…`:
     expects `{layout.sashDivider}`, receives `{layout.divider}` — deterministic
     and pre-existing (no `packages/ui` change in `1132aa14..620454c7`; the
     expectation was last touched in `b756373a` before the Stage 1 work).
- `bunx vitest run --no-file-parallelism` — **401 passed / 1 failed** (only the
  pre-existing sash failure). `--maxWorkers=1` alone is rejected by Vitest
  because per-project `maxWorkers: 4` shares a group order; the serialized run
  is the equivalent single-worker check.
- No test, assertion, gate or threshold was edited or weakened.
