# Stage 2a — 25k `editor-isolation` verification (2026-11-28)

Verification of issue #164 / ADR-0123 at integration tip `c65d4ed2`
(`fix(editor): stop the bounded parse from spinning on CodeMirror's work budget`).
Reports in this folder are verbatim harness copies; **no archived number was edited**.

## Premises

- Vault: `/tmp/opencode/basalt-bench-vault-t134`, **recreated** during this run as
  25,000 generated notes / 98 MB (the original 25,002-file / 119 MB vault was
  removed by a T3 server restart). The isolation fixtures are generated in-app
  by `generateProfileDoc`, so the tier rows remain comparable; vault-derived
  surfaces are not compared here.
- Binary: `bun run build:bench` from the same tree (`VITE_BENCH=1`, prod-minified,
  Electron 45.2.1 / Chrome 156, Linux x86_64).
- Runs are sequential, 25k vault, `editor-isolation` only, `--port 9344`,
  `TMPDIR=/tmp/opencode/stage2-r1b` and `stage2-r2b`.
- The harness copy `scripts/bench/memory-attribution-isolation.ts` changes only
  the watched report path (`bench-editor-isolation.md`) because `editor-isolation`
  never writes `benchmarks-summary.md`. No timing, sampling or assertion logic
  was changed; the copy is a throwaway and is not committed.

## Deviations and excluded runs

1. **r0 — regression diagnostic, excluded.** The first packaged build clamped
   `stopAt` permanently. CodeMirror's `ParseContext.work` restarts the parse
   whenever `treeLen < upto`, so the clamp made dispatch spin until the 20 ms
   budget expired: `base:100KB` dispatch p95 was 21.90 ms against Stage 1's
   3.30 ms. Archived as `bench-editor-isolation-r0-regression.md` and fixed in
   `c65d4ed2` by reporting completion to CodeMirror while the tree stays partial.
2. The same r0 invocation also set `BASALT_REPORTS_DIR`, which made the harness
   watch a different directory from the app's `${TMPDIR}/basalt-reports`, so it
   hit its 900 s watchdog after the report had already been written. r1/r2 omit
   that override and both exit 0.
3. r1 has warm-up/outlier rows (`base:1MB` dispatch p95 34.00 ms, frame p95
   35.90 ms; `+live-preview:1MB` frame p95 72.20 ms; `full:1MB` frame p95
   41.20 ms). They are shown unsmoothed. r2 is clean at the 1 MB tiers.

Both r1 and r2 are completed, timeout-free runs used for the verdict below.

## Min–max ranges across the two valid runs

| tier | dispatch p95 (ms) | frame p95 (ms) | builds/key | ranges/key | docBytes/key |
| --- | --- | --- | --- | --- | --- |
| base:100KB | 3.20–3.90 | 17.50–17.70 | 0.00–0.03 | 0.00–0.50 | 0–133 |
| base:1MB | 4.80–34.00 | 17.30–35.90 | 0.00 | 0.00 | 0 |
| +syntax:100KB | 2.70–3.90 | 17.00–17.10 | 0.00 | 0.00 | 0 |
| +syntax:1MB | 11.90–13.50 | 17.20 | 0.00 | 0.00 | 0 |
| +input:100KB | 2.60–3.50 | 17.00–17.10 | 0.00 | 0.00 | 0 |
| +input:1MB | 4.30–23.70 | 17.10–24.90 | 0.00 | 0.00 | 0 |
| +live-preview:100KB | 2.90–4.10 | 17.10–17.20 | 0.13 | 21.6 | 1,142 |
| +live-preview:1MB | 5.70–10.50 | 21.40–72.20 | 0.20–0.24 | 235.3–259.5 | 13,505–15,889 |
| +suggestions:100KB | 2.60–3.30 | 17.10–17.20 | 0.00 | 0.00 | 0 |
| +suggestions:1MB | 6.30–9.80 | 17.00–17.70 | 0.00 | 0.00 | 0 |
| +links:100KB | 2.80–5.80 | 17.10–17.30 | 0.00 | 0.00 | 0 |
| +links:1MB | 4.20–25.60 | 17.10–31.30 | 0.00 | 0.00 | 0 |
| +block-widgets:100KB | 2.20–5.50 | 17.10–17.50 | 0.00 | 0.00 | 0 |
| +block-widgets:1MB | 3.90–27.20 | 17.30–40.70 | 0.00 | 0.00 | 0 |
| full:100KB | 4.20–5.60 | 17.10–17.40 | 0.12–0.13 | 14.8–16.9 | 1,640–1,875 |
| full:1MB | 7.30–13.80 | 20.10–41.20 | 0.12–0.16 | 15.4–18.0 | 1,718–2,139 |

## Gate verdict (§13 of `docs/benchmark-stats.md`)

| Gate | Observed | Verdict |
| --- | --- | --- |
| Dispatch p95 < 2.00 ms | best row `+block-widgets:100KB` 2.20 ms; `full:1MB` 7.30–13.80 ms | **UNMET** |
| Frame p95 ≤ 16.67 ms | `full:1MB` 20.10–41.20 ms; `+live-preview:1MB` 21.40–72.20 ms; 100 KB rows sit at the ~17.1 ms one-frame floor | **UNMET** |

No gate was weakened, relaxed or renegotiated.

## Did the floor move?

Dispatch did, materially, against the Stage 1 snapshot
[`2026-11-28-stage1-isolation/`](../2026-11-28-stage1-isolation/README.md):
`base:1MB` 10.00–24.20 → 4.80–34.00 ms (r1 warm-up outlier),
`+live-preview:1MB` 11.80–15.80 → 5.70–10.50 ms,
`full:1MB` 15.70–23.00 → 7.30–13.80 ms.

Frame time and rebuild work did **not** improve in the same way:
`+live-preview:1MB` frame 17.30–20.90 → 21.40–72.20 ms and builds/key
0.04 → 0.20–0.24, ranges/key ~48 → 235–260, docBytes/key ~2,350 →
13,500–15,900. The bounded tree leaves more work for the measure-phase
rebuild, so this stage trades dispatch cost for a larger later rebuild. The
1 MB frame gate remains missed, and the structural numbers are worse than
Stage 1's. Any further stage has to address both sides, not just dispatch.

## Static checks

- `bun run lint` — pass (one pre-existing `controller.ts` file-budget warning).
- `cd apps/desktop && bun run typecheck` — pass.
- Full suite — 402/403 files, 3382/3383 tests; the sole failure is
  `sash.test.tsx` expecting `{layout.divider}` while the uncommitted
  `packages/theme/tokens/component.json` in the main worktree supplies
  `{layout.sashDivider}`. That dirty path was not touched.

Live Lens probe was not re-run in this snapshot; Stage 1's probe result still
stands for the existing telemetry. No cost claim in this README rests on a unit
test or a single run.
