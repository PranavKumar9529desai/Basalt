# Editor layout probe — dispatch vs frame, by content shape

- timestamp: 2026-10-23T07:00:39.676Z
- frame budget: 16.67ms
- "frame" spans dispatch + the next rAF, so CM measure/layout land inside it

| shape | sizeKB | dispatch p50 | dispatch p95 | frame p50 | frame p95 | measures/keystroke | frame timeouts |
| --- | --- | --- | --- | --- | --- | --- | --- |
| prose | 4.0 | 1.20 | 1.90 | 16.60 | 18.50 | 8.13 | 0 |
| prose | 10.0 | 0.70 | 1.20 | 16.50 | 17.40 | 7.88 | 0 |
| prose | 100.0 | 0.90 | 1.50 | 16.60 | 17.60 | 7.90 | 0 |
| mixed | 4.0 | 0.70 | 1.00 | 16.70 | 17.60 | 9.80 | 0 |
| mixed | 10.0 | 0.80 | 1.70 | 16.70 | 17.50 | 7.78 | 0 |
| mixed | 100.0 | 2.20 | 4.40 | 20.80 | 24.40 | 7.63 | 0 |
| blocks | 4.0 | 0.60 | 0.80 | 16.70 | 19.00 | 8.13 | 0 |
| blocks | 10.0 | 0.70 | 0.80 | 16.80 | 17.30 | 8.03 | 0 |
| blocks | 100.0 | 1.90 | 2.30 | 13.40 | 32.20 | 7.50 | 0 |
| dql | 4.0 | 0.60 | 0.80 | 16.50 | 17.40 | 9.00 | 0 |
| dql | 10.0 | 0.70 | 1.10 | 16.50 | 17.70 | 7.88 | 0 |
| dql | 100.0 | 1.90 | 2.80 | 16.70 | 17.40 | 7.85 | 0 |

## Reading (baseline, worktree `perf/editor-bench`)

- **Dispatch is not the cost.** p50 0.6–2.2 ms, p95 0.8–4.4 ms across prose /
  mixed / block / dql shapes at 4, 10 and 100 KB. The one-tree-walk live
  preview pays ~1–2 ms per keystroke, not tens.
- **Frame time tracks vsync** (~16.6 ms) at every shape and size; the only
  dropped-frame cells are 100 KB block-heavy (p95 32.2 ms) and 100 KB mixed
  (p95 24.4 ms). Those are the shapes worth attacking.
- **~8 `requestMeasure` calls per keystroke** — flat across shapes (7.5–9.8).
  CM coalesces them into one pass, so they are individually cheap, but the
  fan-out is the standing smell and the prime suspect for the 100 KB frame
  outliers: every block widget's `notifyEditorOfSizeChange` asks for geometry.

## Method notes (learned while building this)

- Restored workspace may open a canvas leaf: `.cm-editor` instances exist but
  `getActiveView()` is null, so benchmark commands silently no-op. Open a
  markdown note before benchmarking.
- `requestAnimationFrame` is throttled in a backgrounded/occluded window, which
  turns the frame column into the probe's own timeout (251 ms). The probe now
  counts frame timeouts and prints them per row; treat any non-zero cell as
  invalid and foreground the window.
- Video-verified: raw rAF latency 16–17 ms with the window foregrounded.
