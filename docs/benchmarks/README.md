# Archived benchmark runs

Dated snapshots of `dev:bench:all` runs. Live harness output still goes to a
temp directory; a run becomes a baseline only when its report folder is copied
here and committed. `/tmp` is volatile and every run overwrites the previous
summary, so an archived snapshot is the durable record of a perf gate.

## Snapshots

| Date | Label | Vault | Result | Folder |
| --- | --- | --- | --- | --- |
| 2027-01-01 | `landing-perf` | `1k` (621 notes), `5k` (5,000-note fixture), `25k` (`temp_vault_1`, 25,039 notes) | Landing-page paired Basalt vs Obsidian 1.16.2 measurements (fresh profile/cache per cold run): **improved** — 25k startup layout `291.9–623.2 ms` vs `2,646.1–2,905.3 ms`, first full index `2,595–2,980 ms` (17 clean runs; 7 host-contended outliers preserved) vs `28,852.8–30,900.7 ms`, post-index PSS `567.2–589.8 MB` vs `1,511.1–1,518.8 MB`; scaling at 621 notes (`260.5–351.3 ms` / `719–759 ms` vs `1,667.1–1,921.6 ms` / `4,076.6–4,677.4 ms`) and 5,000 notes (`286.5–396.1 ms` / `669–805 ms` vs `1,570.1–1,874.9 ms` / `6,592.0–6,798.8 ms`); restricted-mode Obsidian 25k `33,010.9 ms` first index; Obsidian first cold run `65,858.6 ms` and host-contended runs disclosed | [`2027-01-01-landing-perf-report.md`](./2027-01-01-landing-perf-report.md) ([raw](./2027-01-01-landing-perf/)) |
| 2026-12-30 | `rust-sota-705` | `temp_vault_1` (25,039 notes, 362,946 edges, 138.2 MB raw md) | Spec #705 Rust backend Phase 2 (`4fedca423`, Tracks A–C `#706`–`#708`, `--release` multi-run): **improved vs `1fc9ce478` / trade vs Phase 1 `51f6106f2`** — Vault net RSS `28.68–29.35→19.26–19.70 MB` (`n=3`, −74.5% vs original), cold `index_directory` `342.3–358.0→184–233.9 ms` (median `193.6 ms`, `n=7`), Tantivy cold index `2,420→950–1,130 ms` (`n=2`, 7.7–9.2× faster than original), warm `populate_vault_redb` `33.31–37.57→20.45–23.40 ms` (`n=3`); trades vs Phase 1: transient 8-thread bulk peak RSS `146.5–163.8→246.0–246.8 MB`, `VaultDb` v10 `16.57→32.64 MB` / persist `86.7–89.7→102.3–103.5 ms` (persists unified `StringArena`), unmerged `task-todo:Gym` `0.50–0.52→2.00–2.01 ms`, `build_flat_tree`/`graph_snapshot` `14.5–15.3/24.0–26.3→18.5–21.9/32.1–32.6 ms` | [`2026-12-30-rust-sota-705-report.md`](./2026-12-30-rust-sota-705-report.md) ([raw](./2026-12-30-rust-sota-705/)) |
| 2026-12-30 | `rust-sota-694` | `temp_vault_1` (25,039 notes, 362,946 edges, 138.2 MB raw md) | Spec #694 Rust backend overhaul (`51f6106f2`, post-2-pass Neon review, `--release` multi-run): **improved** — Vault net RSS `76.2–76.8→28.68–29.35 MB` (`n=3`), `index_directory` `700–1,094→342.3–358.0 ms`, serial `extract_metadata` `299→78–80 ms` (`n=2`), Tantivy cold index `8,710→2,420 ms` & disk `63.18→30.01 MB` & peak RSS `247.39→146.46–163.77 MB` (`n=2`), scoped `task-todo:Gym` `225.0→0.501–0.522 ms` (`n=2`), warm `populate_vault_redb` `264–554→33.31–37.57 ms` (`n=3`), `VaultDb` v9 `32.64→16.57 MB` (`n=3`), `build_warm_flat_tree` `235.8→11.16–12.94 ms` (`n=3`), `build_graph_snapshot` `551.1→24.03–26.27 ms` (`n=3`), Tier 1 cold boot `49.98–51.80 ms` (`n=2`) | [`2026-12-30-rust-sota-694-report.md`](./2026-12-30-rust-sota-694-report.md) ([raw](./2026-12-30-rust-sota-694/)) |
| 2026-12-26 | `final-main-post-remediation-25k` | 25k generated notes | Final post-remediation (#668, `820401fef`): **trade** — vs previous final `2de6c5926`: `editor-typing` dispatch p95 improved 7/9 rows (0 timeouts both runs; 11 improved/8 worsened cells overall, ranges/key worsened 3/9 rows and docBytes/key 4/9); TTI mixed (webview 680.40–1020.80 ms, r1 474.0 ms hidden frame1 wait); tree IPC mean 7.46–7.50 vs 6.10–7.15 ms, 1.59 MB `open_note_bundle` mean 10.88–10.95 vs 8.97–9.67 ms, `refreshVaultTree()` mean 51.35–51.94 vs 44.82–45.18 ms, post-GC heap before/after 29.11/31.65 vs 29.17–29.18/31.70–31.71 MiB, delta +2.537 vs +2.529–2.533 MiB; `note-open`/`warm-switch` paired ranges worsened (r1 ~2000 ms hidden-window cadence; r2 slower than prior) | [`2026-12-26-final-main-post-remediation-25k/`](./2026-12-26-final-main-post-remediation-25k/) |
| 2026-12-26 | `final-main-25k` | 25k generated notes | Final main (#661): **trade** — `open_note_bundle` small/large mean/p50 improved (1.59 MB mean 11.47–12.33→8.97–9.67 ms), `refreshVaultTree()` p50 51.9–53.1→39.9–42.0 ms, post-GC heap before/after 35.57–35.58/38.02→29.17–29.18/31.70–31.71 MiB (delta +2.438–2.447→+2.529–2.533 MiB); TTI webview 652.80–1031.00 ms (r1 off-workspace 466.8 ms frame1 wait; mixed vs 602.80–688.90); `editor-typing` dispatch p95 worsened 7/9 rows, frame p95 improved 7/9 (1 mixed, 1 worsened; 8 baseline rows timed out; final 0 timeouts); `note-open`/`warm-switch` fresh post-fix evidence only (prior failed; no improvement claim) | [`2026-12-26-final-main-25k/`](./2026-12-26-final-main-25k/) |
| 2026-12-26 | `stage4-final-25k` | 25k generated notes | Stage 4 final (#648): **trade** — TTI webview 919.8–938.9→602.8–688.9 ms (<800 ms target), process 842.7–884.2→527.1–614.6 ms, post-GC heap after `refreshVaultTree()` 59.4→38.0 MiB (delta +16.8→+2.45 MiB), `editor-typing` 10KB prose-type frame p50 16.5–16.6 ms (other rows off-workspace XWayland rAF timeouts); worsened `open_note_bundle` 1.59 MB mean 9.39–10.60→11.47–12.33 ms and `refreshVaultTree()` p50 46.1–47.5→51.9–53.1 ms; `note-open` harness readiness timeout (`noteOpen.ts`) archived verbatim and fixed later in #650 | [`2026-12-26-stage4-final-25k/`](./2026-12-26-stage4-final-25k/) |
| 2026-12-25 | `stage3-25k` | 25k generated notes | Stage 3 gate (#631): trade — `open_note_bundle` 1.59 MB binary-body p50 24.7–26.0→9.3–9.6 ms, TTI webview 987.7–1046.1→919.8–938.9 ms; columnar `refreshVaultTree()` p50 40.6–41.0→46.1–47.5 ms (+4.4 MiB heap delta); `invoke(boot)` 19.6–20.3→31.1–50.3 ms | [`2026-12-25-stage3-25k/`](./2026-12-25-stage3-25k/) |
| 2026-12-06 | `adr-0126-25k` | 25k generated notes | ADR-0126 verification: `note-open` 1MB open-cold p95 61.50ms (vs 379.40ms), 1KB p95 44.70ms (vs 253.20ms), TTI 539.7ms, graph pan p50 16.50ms | [`2026-12-06-adr-0126-25k/`](./2026-12-06-adr-0126-25k/) |
| 2026-11-28 | `editor-isolation-runner` | 25k generated notes | Canonical one-command run completed; report and vault manifest archived | [`2026-11-28-editor-isolation-runner/`](./2026-11-28-editor-isolation-runner/) |
| 2026-11-28 | `stage1-isolation` | 25k generated notes | Stage 1 dispatch floor moved; 2 ms dispatch and 16.67 ms frame gates still unmet (r2 contaminated, r4 failed, both reported) | [`2026-11-28-stage1-isolation/`](./2026-11-28-stage1-isolation/) |
| 2026-11-27 | `lens-verify-25k` | 25k generated notes | 10/10 surfaces passed, 0 failed, 0 contaminated, 69/73 real deltas | [`2026-11-27-lens-verify-25k/`](./2026-11-27-lens-verify-25k/) |
| 2026-11-27 | `editor-perf-after` | 25k generated notes | catastrophic editor bottlenecks removed; 2 ms dispatch and warm-switch gates still missed | [`2026-11-27-editor-perf-after/`](./2026-11-27-editor-perf-after/) |
| 2026-11-27 | `pkg-bench-25k-v4` | 25k synthetic notes | 10/10 surfaces passed, 0 failed, 0 contaminated | [`2026-11-27-25k/`](./2026-11-27-25k/) |
| 2026-11-27 | TTI, warm 954-note vault | 954 notes | single-launch boot report | [`2026-11-27-tti-954/`](./2026-11-27-tti-954/) |
| 2026-12-01 | `chromium-flags` | small bench vault | both switch arms rejected: no idle reduction, GPU arm regressed 4–9× | [`2026-12-01-chromium-flags/`](./2026-12-01-chromium-flags/) |

## Foreground frame cadence

The harness passes `--disable-background-timer-throttling`,
`--disable-renderer-backgrounding` and `--disable-backgrounding-occluded-windows`
by default. Without them an unfocused window throttles rAF: editor rows fall
back at 250 ms and canvas's bare `frame()` never resolves. Pass
`--no-anti-throttle` only when the browser's background behaviour is itself the
subject of the measurement.

## Running with a persistent report directory

The harness honours `TMPDIR`: `write_dev_report` uses the process temp dir and
`memory-attribution.ts` looks in `$TMPDIR/basalt-reports`. Point it at a
repo-local directory instead of `/tmp`:

```bash
TMPDIR="$PWD/target/bench-reports" bun scripts/bench/memory-attribution.ts \
  --vault <vault> --label <label> --bench all ...
# reports: target/bench-reports/basalt-reports/
```

`target/` survives normal use but is not committed. Archive a run by copying
that folder to `docs/benchmarks/<YYYY-MM-DD>-<label>/` and updating the table
above. Never edit archived numbers in place; add a new snapshot and compare.

For a packaged `editor-isolation` suite run, use the [canonical one-command runner](./editor-isolation-run.md)
instead of a copied harness with a changed watched-report path.
