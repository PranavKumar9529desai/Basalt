# Final Main Verification Archive (25k-note vault, packaged `VITE_BENCH=1`)

- **Spec:** GitHub issue #599, final evidence gate #661 (T50); supersedes the pre-remediation Stage 4 archive [`2026-12-26-stage4-final-25k/`](../2026-12-26-stage4-final-25k/README.md)
- **Frozen code HEAD:** `2de6c59268618bf06a45af3402e76fd0be0123af` (`fix(review): widen and migrate G2 module-state gate`)
- **Comparison baseline:** Stage 4 pre-remediation archive (`a59c2404c`); Stage 3 archive (`6a74156cb`) where useful
- **Date:** 2026-12-26
- **Runs per surface:** 2 (`r1`, `r2`)
- **Build meta:** [`bench-meta.json`](./bench-meta.json) — `viteBench: true`, `gitHead: 2de6c59268618bf06a45af3402e76fd0be0123af`, built by `bun run build:bench` (full unpacked Linux bench build); `bun run bench:doctor` reported `usable`.
- **Vault:** `/tmp/basalt-bench-vault-25k` (`25,000` notes, `5,405,903` bytes, `sha256=538fcfe751519d1695d5e8540729047e7e0ef705269232d80d4ae6a32161c5ba`, see [`vault-manifest.json`](./vault-manifest.json))
- **Launch path:** Packaged `apps/desktop/dist-packages/linux-unpacked/desktop` (`VITE_BENCH=1`, XWayland `x11`) launched silently onto Hyprland workspace `2 silent` via `hyprctl eval 'hl.exec_cmd("bash -lc ...", { workspace = "2 silent" })'` with no workspace switching or focusing. All TTI runs report `ws: document unfocused at layout (1=yes) = 1.0`.
- **Result:** **trade** — final main improves `open_note_bundle` small/large means/p50s, `get_vault_tree` mean/p50, `refreshVaultTree()` mean/p50, and retained JS heap vs pre-remediation Stage 4, but `editor-typing` dispatch p95 worsened on 7/9 rows and `TTI (webview)`'s range overlaps/worsens its upper bound (r1 1031.00 ms from an off-workspace 466.8 ms frame1 wait; r2 652.80 ms); post-GC refresh heap delta is marginally larger (`+2.529–2.533` vs `+2.438–2.447` MiB). `note-open`/`warm-switch` are fresh post-fix evidence only (prior Stage 4 failed; no improvement claim).
- **Archive scope:** superseded by the post-remediation frozen-main packaged 25k archive [`2026-12-26-final-main-post-remediation-25k/`](../2026-12-26-final-main-post-remediation-25k/README.md) built on code HEAD `820401fefe5561570e6a08d82f62464d81db4493`; this folder remains the historical `2de6c5926` snapshot.
- **Gate verdict:** unchanged (no threshold, phase, sampling rule, or assertion edited)

## Reproduction

- Build and pre-flight (headless): `bun install --frozen-lockfile`, `bun run build:bench`, `bun run bench:doctor`; verified [`bench-meta.json`](./bench-meta.json) has `viteBench: true` and frozen `gitHead`.
- Packaged `bench:prod` surfaces (2 distinct runs each, all launched only via `hyprctl eval` on workspace `2 silent`; logs/exit status under `/tmp`):
  - `bun run bench:prod -- --bench tti`
  - `bun run bench:prod -- --bench note-open --tier 1KB --tier 100KB --tier 1MB`
  - `bun run bench:prod -- --bench editor-typing`
- Tree / IPC / binary-body / heap probe (throwaway scratch probe outside the repo, run twice against the same packaged binary, same methodology as Stage 3/4):
  - 30× `get_vault_tree` cached BTRE v4 bytes (`1,950,145` B)
  - 25× `open_note_bundle` small (`Bench Note 00001.md`) and large (`probe-1mb.md`, `1,590,013` B UTF-8 with non-ASCII/emoji, removed after probe; verified `largeTextOk: true`)
  - 20× `refreshVaultTree()` decode + install, with forced GC (`--js-flags=--expose-gc`) before, after, and after one extra refresh

## Boot TTI (min–max across r1–r2, off-workspace `unfocused=1`)

| Metric | Stage 3 (`6a74156cb`) | Stage 4 pre-remediation (`a59c2404c`) | Final main (`2de6c5926`) | Direction vs Stage 4 |
| --- | --- | --- | --- | --- |
| `TTI (webview)`: nav start → painted (ms) | 919.80–938.90 | 602.80–688.90 | 652.80–1031.00 | mixed (r2 within range; r1 off-workspace frame1 wait) |
| `TTI (process, anchored)`: spawn → painted (ms) | 842.70–884.20 | 527.10–614.60 | 578.90–932.70 | mixed |
| `TTI (work)`: nav start → layout done (ms) | 677.30–732.50 | 593.50–675.20 | 564.20–642.30 | mixed |
| `loader: invoke(boot)` round-trip (ms) | 31.10–50.30 | 36.90–46.60 | 16.20–33.60 | **improved** |
| Boot report JS heap used / allocated (MiB) | — | 45.5–46.5 / 63.8–64.4 | 34.3–38.0 / 47.4–49.2 | **improved** |

`TTI (webview)` r1 is `1031.00` ms because `ws: layout done → frame1 start (vsync wait + sched)` measured `466.8` ms, marked `No compositor frame: window hidden, off-workspace or occluded`; r2 measured `10.5` ms for that phase and `652.8` ms webview TTI. Both numbers are published verbatim; only one of two runs is under the `<800` ms target, so this archive does not claim the target is met across runs.

## Tree, Binary-Body, IPC & Heap Probe (min–max across r1–r2)

| Metric | Stage 3 (`6a74156cb`) | Stage 4 pre-remediation (`a59c2404c`) | Final main (`2de6c5926`) | Direction vs Stage 4 |
| --- | --- | --- | --- | --- |
| `get_vault_tree` payload bytes | 1,950,145 B | 1,950,145 B | 1,950,145 B | unchanged |
| `get_vault_tree` IPC mean / p50 / p95 / max (ms) | 6.10–6.96 / 5.9–6.2 / 7.6–12.1 / 8.0–16.9 | 7.19–13.31 / 6.8–7.7 / 10.9–12.6 / 14.1–163.7 | 6.10–7.15 / 5.2–6.1 / 9.9–12.0 / 15.7–17.4 | mean **improved**, p50 **improved**, p95 mixed, max mixed (no 163.7 ms spike) |
| Rust `get_vault_tree:cached-binary` total (ms) | 0.003 | 0.003–0.004 | 0.002–0.003 | comparable (ranges touch at 0.003) |
| `open_note_bundle` small mean / p50 / p95 (ms) | 0.30–0.66 / 0.2–0.7 / 0.9–1.2 | 0.48–1.42 / 0.4–0.9 / 1.0–7.0 | 0.16–0.40 / 0.1–0.3 / 0.4–1.0 | mean **improved**, p50 **improved**, p95 mixed (touches at 1.0) |
| `open_note_bundle` 1.59 MB mean / p50 / p95 (ms) | 9.39–10.60 / 9.3–9.6 / 10.1–14.7 | 11.47–12.33 / 11.4–11.6 / 13.2–14.4 | 8.97–9.67 / 9.0–9.4 / 9.5–11.4 | **improved** (mean/p50/p95 all wholly below Stage 4) |
| `open_note_bundle` 1.59 MB UTF-8 integrity | `largeTextOk: true` | `largeTextOk: true` | `largeTextOk: true` | pass |
| `refreshVaultTree()` mean / p50 / p95 / max (ms) | 49.00–50.87 / 46.1–47.5 / 59.1–79.8 / 81.1–92.8 | 53.63–55.61 / 51.9–53.1 / 57.5–78.8 / 80.8–81.7 | 44.82–45.18 / 39.9–42.0 / 55.4–67.3 / 71.2–79.3 | mean **improved**, p50 **improved**, p95 mixed, max **improved** |
| Post-GC JS heap before refresh (MiB) | 42.59–42.64 | 35.57–35.58 | 29.17–29.18 | **improved** (−6.4 MiB) |
| Post-GC JS heap after refresh (MiB) | 59.40–59.44 | 38.02 | 31.70–31.71 | **improved** (−6.3 MiB) |
| Post-GC heap used delta after `refreshVaultTree()` (MiB) | +16.795–16.806 | +2.438–2.447 | +2.529–2.533 | **worsened** (+0.09 MiB vs Stage 4; still 6.6× smaller than Stage 3) |
| Post-GC heap used delta after 1 extra refresh (KiB) | +6.29–9.96 | +7.70–10.77 | +10.71–11.25 | mixed (no leak) |

`loadedScriptCount: 0` in `t50-final-probe-r*.json` is a custom-protocol artifact: builds served over the custom protocol emit no resource-timing entries, so the probe did not measure loaded chunks or scripts. `reactChunksLoaded: []` is likewise not a loaded-chunk measurement. Zero-React eager preload is proven by the production build gate (`assertCleanEntryPreload` / `apps/desktop/vite/chunks.test.ts`); `react-vendor` stays lazy and unloaded on boot into native views.

## `note-open` (incl. `warm-switch` tab switch) — fresh post-fix evidence

Both runs completed successfully after the #650 readiness fix (20 samples per row) with `warm-switch` rows present. This is **fresh-only evidence**: the prior Stage 4 pre-remediation runs both failed in `1KB/open-cold` with `ERROR: editor did not load 1024B note in time`, and the Stage 3 archived runs were dominated by ~1000–2004 ms off-workspace hidden-window frame-wait cadence. No paired before/after claim is made and this archive claims no improvement for `note-open`.

| Tier | Phase | n | Mean (ms) | p50 (ms) | p95 (ms) | Max (ms) |
| --- | --- | ---: | --- | --- | --- | --- |
| 1KB | open-cold | 20 | 33.58–40.48 | 33.00–33.40 | 33.90–34.20 | 39.90–180.40 |
| 1KB | warm-switch | 20 | 34.86–35.02 | 33.30–33.40 | 42.50–43.00 | 52.80–53.60 |
| 100KB | open-cold | 20 | 43.87–44.00 | 35.10–35.50 | 41.30–41.50 | 200.60–200.70 |
| 100KB | warm-switch | 20 | 43.61–43.92 | 39.70–40.20 | 49.10–71.40 | 73.10–92.20 |
| 1MB | open-cold | 20 | 97.06–102.73 | 97.70–101.00 | 102.50–110.90 | 119.90–122.00 |
| 1MB | warm-switch | 20 | 113.77–115.45 | 107.40–110.60 | 142.10–142.10 | 150.70–169.20 |

The harness flags all three `warm-switch` p95 rows over the 33 ms budget (1MB `142.10 ms`, 100KB `49.10–71.40 ms`, 1KB `42.50–43.00 ms`). Both runs log the expected `deleteFixtureTab "bench-note-1kb.md": internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash` cleanup note; it is not a benchmark failure.

## `editor-typing` paired metrics (`heavy-mixed`, Stage 4 pre-remediation vs final main, off-workspace `unfocused=1`)

Paired min–max ranges across the two archived runs per side (`t49-final-typing-r1/r2` for Stage 4 pre-remediation `a59c2404c`; `t50-final-typing-r1/r2` for final main `2de6c5926`). Every cell is `Stage 4 range → final main range (direction)` over the five Rule 1 metrics. Directions use the [scorecard rules](../../conventions/performance-work.md#scorecard-rules) (lower is better; `improved`/`worsened` only when the whole range is below/above; `mixed` when ranges overlap or touch; `unchanged` when identical).

**Result:** **trade** (Rule 1: at least one improved metric and at least one worsened metric — dispatch p95 worsened on 7/9 rows (mixed on 2) while frame p95 improved on 7/9 rows (mixed on 1, worsened on 1); never an improvement claim). **Gate verdict:** unchanged.

| Row (`scenario@sizeKB`) | Timeouts S4 r1/r2 → final r1/r2 | dispatch p95 (ms) | frame p95 (ms) | builds/key | ranges/key | docBytes/key |
| --- | --- | --- | --- | --- | --- | --- |
| `prose-type@10KB` | 0/0 → 0/0 | 6.70–8.60 → 20.40–25.10 (**worsened**) | 17.30–20.70 → 40.60–152.20 (**worsened**) | 1.07–1.20 → 1.20–1.27 (mixed) | 125.9–139.5 → 135.5–136.5 (mixed) | 13,031–14,628 → 14,505–14,518 (mixed) |
| `widget-adjacent@10KB` * | 11/10 → 0/0 | 8.10–45.30 → 10.70–25.30 (mixed) | 258.50–295.60 → 17.10–27.80 (**improved**) | 1.33–1.40 → 1.00–1.13 (**improved**) | 146.7–154.0 → 98.0–111.1 (**improved**) | 14,997–15,746 → 10,704–12,132 (**improved**) |
| `delete-burst@10KB` * | 11/11 → 0/0 | 8.20–10.40 → 10.80–32.80 (**worsened**) | 258.50–260.70 → 17.70–37.60 (**improved**) | 1.33–1.40 → 1.00–1.13 (**improved**) | 137.1–145.3 → 99.0–112.2 (**improved**) | 14,261–15,043 → 10,532–11,936 (**improved**) |
| `prose-type@100KB` * | 11/12 → 0/0 | 5.30–6.40 → 10.60–98.00 (**worsened**) | 255.50–256.60 → 17.80–261.70 (mixed) | 1.40–1.40 → 1.07–1.13 (**improved**) | 175.0–175.0 → 115.2–141.7 (**improved**) | 19,592–19,631 → 12,657–15,887 (**improved**) |
| `widget-adjacent@100KB` * | 12/11 → 0/0 | 7.20–8.60 → 32.10–46.60 (**worsened**) | 257.60–258.30 → 49.10–71.60 (**improved**) | 1.40–1.53 → 1.00–1.07 (**improved**) | 121.8–133.4 → 107.0–114.1 (**improved**) | 14,226–15,580 → 11,865–12,657 (**improved**) |
| `delete-burst@100KB` * | 11/11 → 0/0 | 8.10–17.10 → 25.40–26.20 (**worsened**) | 258.40–267.50 → 62.80–110.90 (**improved**) | 2.07–2.40 → 1.27–1.27 (**improved**) | 227.6–316.7 → 111.6–138.4 (**improved**) | 40,067–43,810 → 18,005–21,286 (**improved**) |
| `prose-type@1024KB` * | 11/11 → 0/0 | 6.80–10.20 → 32.90–52.90 (**worsened**) | 257.00–260.40 → 73.20–204.20 (**improved**) | 1.33–2.13 → 1.20–1.27 (**improved**) | 118.7–183.7 → 103.9–123.9 (mixed) | 13,829–19,065 → 13,072–14,518 (mixed) |
| `widget-adjacent@1024KB` * | 11/11 → 0/0 | 8.60–9.60 → 24.70–43.80 (**worsened**) | 259.00–259.80 → 61.50–164.80 (**improved**) | 1.40–2.47 → 1.00–1.33 (**improved**) | 138.6–236.3 → 111.8–113.0 (**improved**) | 16,690–26,937 → 13,324–13,692 (**improved**) |
| `delete-burst@1024KB` * | 12/12 → 0/0 | 21.70–23.00 → 19.50–44.50 (mixed) | 270.00–270.60 → 142.20–190.70 (**improved**) | 1.40–1.53 → 1.27–1.40 (mixed) | 138.6–149.1 → 83.3–112.3 (**improved**) | 16,056–16,423 → 12,968–13,890 (**improved**) |

\* These 8 Stage 4 pre-remediation rows hit 10–12 `nextFrame()` timeouts per 15 samples in both runs from off-workspace XWayland compositor pacing; their baseline frame p95 measured the hidden-workspace ~255–295 ms fallback cadence, not editor cost. Final main had **0 timeouts in all 9 rows in both runs**. Only `prose-type@10KB` was timeout-free on both sides; it shows frame p95 **worsened** (17.30–20.70 → 40.60–152.20 ms) and dispatch p95 worsened, so the frame improvement on 7 timed-out rows (1 mixed) is reported with that pacing/timeout caveat and is not treated as a clean isolated win.

## Caveats

- All packaged runs launched silently on Hyprland workspace `2 silent` with no focus/workspace switching (XWayland `x11`, `--disable-background-timer-throttling`, `--disable-renderer-backgrounding`, `--disable-backgrounding-occluded-windows`). Off-workspace hidden-window compositor pacing can inflate frame-wait phases (TTI r1's 466.8 ms `frame1 start` wait; Stage 4's `nextFrame()` timeouts). All numbers are verbatim measured values; nothing is invented, interpolated, or trimmed.
- `note-open` has no paired baseline (Stage 4 failed before #650; Stage 3 suffered different hidden-window cadence); fresh-only evidence, no improvement claim.
- Isolated XDG profiles log the expected `host_trash_paths: Failed to move item to trash` note during fixture cleanup.
- Small-vault numbers are not used anywhere in this archive.
- Each archived detail `.md` is the verbatim per-surface report from that run (`tti-report.md`, `bench-note-open.md`, `bench-editor-typing.md`); each `.run.json` is the harness `run.json` metadata for that run (its `reportSha256` hashes the runner's watched combined-summary file from the same run).
- Archived files are listed in [`sha256sum.txt`](./sha256sum.txt); verify with `sha256sum -c sha256sum.txt` inside this directory.
