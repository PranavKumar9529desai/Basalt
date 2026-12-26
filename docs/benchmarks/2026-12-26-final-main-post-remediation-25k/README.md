# Final Main Post-Remediation Verification Archive (25k-note vault, packaged `VITE_BENCH=1`)

- **Spec:** GitHub issue #599, final evidence follow-up issue #668 (T50 post-remediation); supersedes the #661 archive [`2026-12-26-final-main-25k/`](../2026-12-26-final-main-25k/README.md) (built on `2de6c5926`)
- **Frozen code HEAD:** `820401fefe5561570e6a08d82f62464d81db4493` (`fix(feature-state): install state in standalone tests and tighten freeze gate`)
- **Comparison baseline:** previous final archive [`2026-12-26-final-main-25k/`](../2026-12-26-final-main-25k/README.md) (`2de6c59268618bf06a45af3402e76fd0be0123af`, immediate predecessor); Stage 4 pre-remediation (`a59c2404c`) and Stage 3 (`6a74156cb`) where useful
- **Date:** 2026-12-26
- **Runs per surface:** 2 (`r1`, `r2`)
- **Build meta:** [`bench-meta.json`](./bench-meta.json) — `viteBench: true`, `gitHead: 820401fefe5561570e6a08d82f62464d81db4493`, `builtAt: 2026-12-26T05:31:06.721Z`, built by `bun run build:bench` (full unpacked Linux bench build); `bun run bench:doctor` reported `verdict=usable` (`VITE_BENCH=1 (820401fef)`, 25k vault OK).
- **Vault:** `/tmp/basalt-bench-vault-25k` (`25,000` notes, `5,405,903` bytes, `sha256=538fcfe751519d1695d5e8540729047e7e0ef705269232d80d4ae6a32161c5ba`, see [`vault-manifest.json`](./vault-manifest.json))
- **Launch path:** Packaged `apps/desktop/dist-packages/linux-unpacked/desktop` (`VITE_BENCH=1`, XWayland `x11`) launched silently onto Hyprland workspace `2 silent` via `hyprctl eval 'hl.exec_cmd("bash -lc ...", { workspace = "2 silent" })'` with no workspace switching or focusing. All TTI runs report `ws: document unfocused at layout (1=yes) = 1.0`.
- **Result:** **trade** — on frozen final main (`820401fef`) vs the previous final archive (`2de6c5926`): `editor-typing` dispatch p95 improved on 7/9 rows (2 mixed) with 0 timeouts in both runs, but structural typing cost worsened on 8/45 metric cells (ranges/key worsened on 3/9 rows, docBytes/key on 4/9 rows, builds/key on 1/9 row); boot TTI metrics are mixed; tree/IPC/heap prose probe metrics worsened (`get_vault_tree` mean/p50/p95, `open_note_bundle` 1.59 MB mean/p50/p95, `refreshVaultTree()` mean/p50/p95; post-GC heap before/after marginally lower, +2.537 MiB refresh delta vs +2.529–2.533 MiB); `note-open`/`warm-switch` paired evidence worsened in range (r1 hit ~2000 ms off-workspace hidden-window frame cadence, r2 slower than the prior archive). Never an improvement claim.
- **Gate verdict:** unchanged (no threshold, phase, sampling rule, or assertion edited)

## Reproduction

- Build and pre-flight (headless): `bun install --frozen-lockfile`, `bun run build:bench`, `bun run bench:doctor`; verified [`bench-meta.json`](./bench-meta.json) has `viteBench: true` and frozen `gitHead`.
- Packaged `bench:prod` surfaces (2 distinct runs each, all launched only via `hyprctl eval` on workspace `2 silent`; logs/exit status under `/tmp`):
  - `bun run bench:prod -- --bench tti`
  - `bun run bench:prod -- --bench note-open --tier 1KB --tier 100KB --tier 1MB`
  - `bun run bench:prod -- --bench editor-typing`
- Tree / IPC / binary-body / heap probe (throwaway scratch probe outside the repo, run twice against the same packaged binary, same methodology as Stage 3/4 and the #661 archive):
  - 30× `get_vault_tree` cached BTRE v4 bytes (`1,950,145` B)
  - 25× `open_note_bundle` small (`Bench Note 00001.md`) and large (`probe-1mb.md`, `1,590,013` B UTF-8 with non-ASCII/emoji, removed after probe; verified `largeTextOk: true`)
  - 20× `refreshVaultTree()` decode + install, with forced GC (`--js-flags=--expose-gc`) before, after, and after one extra refresh

## Boot TTI (min–max across r1–r2, off-workspace `unfocused=1`)

| Metric | Stage 3 (`6a74156cb`) | Stage 4 pre-remediation (`a59c2404c`) | Previous final (`2de6c5926`) | Final post-remediation (`820401fef`) | Direction vs previous final |
| --- | --- | --- | --- | --- | --- |
| `TTI (webview)`: nav start → painted (ms) | 919.80–938.90 | 602.80–688.90 | 652.80–1031.00 | 680.40–1020.80 | mixed (r1 off-workspace frame1 wait; r2 680.40 under 800 ms) |
| `TTI (process, anchored)`: spawn → painted (ms) | 842.70–884.20 | 527.10–614.60 | 578.90–932.70 | 602.70–935.70 | mixed |
| `TTI (work)`: nav start → layout done (ms) | 677.30–732.50 | 593.50–675.20 | 564.20–642.30 | 546.80–668.30 | mixed |
| `loader: invoke(boot)` round-trip (ms) | 31.10–50.30 | 36.90–46.60 | 16.20–33.60 | 18.70–29.10 | mixed |
| Boot report JS heap used / allocated (MiB) | — | 45.5–46.5 / 63.8–64.4 | 34.3–38.0 / 47.4–49.2 | 25.4–36.3 / 39.8–48.8 | mixed |

`TTI (webview)` r1 is `1020.80` ms because `ws: layout done → frame1 start (vsync wait + sched)` measured `474.0` ms, marked `No compositor frame: window hidden, off-workspace or occluded`; r2 measured `12.1` ms for that phase and `680.40` ms webview TTI. Both numbers are published verbatim; only one of two runs is under the `<800` ms target, so this archive does not claim the target is met across runs.

## Tree, Binary-Body, IPC & Heap Probe (min–max across r1–r2)

| Metric | Stage 3 (`6a74156cb`) | Stage 4 pre-remediation (`a59c2404c`) | Previous final (`2de6c5926`) | Final post-remediation (`820401fef`) | Direction vs previous final |
| --- | --- | --- | --- | --- | --- |
| `get_vault_tree` payload bytes | 1,950,145 B | 1,950,145 B | 1,950,145 B | 1,950,145 B | unchanged |
| `get_vault_tree` IPC mean / p50 / p95 / max (ms) | 6.10–6.96 / 5.9–6.2 / 7.6–12.1 / 8.0–16.9 | 7.19–13.31 / 6.8–7.7 / 10.9–12.6 / 14.1–163.7 | 6.10–7.15 / 5.2–6.1 / 9.9–12.0 / 15.7–17.4 | 7.46–7.50 / 6.7–7.0 / 13.7–13.9 / 17.1–17.7 | mean **worsened**, p50 **worsened**, p95 **worsened**, max mixed |
| Rust `get_vault_tree:cached-binary` total (ms) | 0.003 | 0.003–0.004 | 0.002–0.003 | 0.003–0.004 | mixed (touches at 0.003) |
| `open_note_bundle` small mean / p50 / p95 (ms) | 0.30–0.66 / 0.2–0.7 / 0.9–1.2 | 0.48–1.42 / 0.4–0.9 / 1.0–7.0 | 0.16–0.40 / 0.1–0.3 / 0.4–1.0 | 0.332–0.368 / 0.2–0.3 / 0.8–1.0 | mixed |
| `open_note_bundle` 1.59 MB mean / p50 / p95 (ms) | 9.39–10.60 / 9.3–9.6 / 10.1–14.7 | 11.47–12.33 / 11.4–11.6 / 13.2–14.4 | 8.97–9.67 / 9.0–9.4 / 9.5–11.4 | 10.88–10.95 / 10.6–11.0 / 12.6–12.7 | **worsened** (mean/p50/p95 all wholly above previous final) |
| `open_note_bundle` 1.59 MB UTF-8 integrity | `largeTextOk: true` | `largeTextOk: true` | `largeTextOk: true` | `largeTextOk: true` | pass |
| `refreshVaultTree()` mean / p50 / p95 / max (ms) | 49.00–50.87 / 46.1–47.5 / 59.1–79.8 / 81.1–92.8 | 53.63–55.61 / 51.9–53.1 / 57.5–78.8 / 80.8–81.7 | 44.82–45.18 / 39.9–42.0 / 55.4–67.3 / 71.2–79.3 | 51.35–51.94 / 48.6–48.9 / 73.8–75.1 / 76.2–80.4 | mean **worsened**, p50 **worsened**, p95 **worsened**, max mixed |
| Post-GC JS heap before refresh (MiB) | 42.59–42.64 | 35.57–35.58 | 29.17–29.18 | 29.11 | **improved** (−0.06–0.07 MiB vs previous final) |
| Post-GC JS heap after refresh (MiB) | 59.40–59.44 | 38.02 | 31.70–31.71 | 31.65 | **improved** (−0.05–0.06 MiB vs previous final) |
| Post-GC heap used delta after `refreshVaultTree()` (MiB) | +16.795–16.806 | +2.438–2.447 | +2.529–2.533 | +2.537 | **worsened** (+0.004–0.008 MiB vs previous final; still ~6.6× smaller than Stage 3) |
| Post-GC heap used delta after 1 extra refresh (KiB) | +6.29–9.96 | +7.70–10.77 | +10.71–11.25 | +10.77–10.83 | mixed (inside previous final range; no leak) |

`loadedScriptCount: 0` in `t50-post-probe-r*.json` is a custom-protocol artifact: builds served over the custom protocol emit no resource-timing entries, so the probe did not measure loaded chunks or scripts. `reactChunksLoaded: []` is likewise not a loaded-chunk measurement. Zero-React eager preload is proven by the production build gate (`assertCleanEntryPreload` / `apps/desktop/vite/chunks.test.ts`); `react-vendor` stays lazy and unloaded on boot into native views.

## `note-open` (incl. `warm-switch` tab switch) — fresh paired evidence vs previous final

Both runs on both sides completed successfully (20 samples per row) with `warm-switch` rows present. Baseline is the previous final archive (`2de6c5926`, `t50-final-note-open-r1/r2`); new side is `t50-post-note-open-r1/r2` (`820401fef`). The new side's ranges are wholly above the previous final for almost every cell: r1 hit the off-workspace hidden-window ~2000 ms fallback frame cadence across most samples, and r2 was slower than the previous final even at p50. No A/B reverted-side run was archived, so no causal attribution (code vs environment/pacing) is made; numbers are verbatim.

| Tier | Phase | n | Mean (ms) prev → new (direction) | p50 (ms) prev → new (direction) | p95 (ms) prev → new (direction) | Max (ms) prev → new (direction) |
| --- | --- | ---: | --- | --- | --- | --- |
| 1KB | open-cold | 20 | 33.58–40.48 → 69.20–726.26 (**worsened**) | 33.00–33.40 → 33.70–57.00 (**worsened**) | 33.90–34.20 → 102.40–2002.30 (**worsened**) | 39.90–180.40 → 156.30–2002.40 (mixed) |
| 1KB | warm-switch | 20 | 34.86–35.02 → 57.38–1951.99 (**worsened**) | 33.30–33.40 → 55.90–2002.40 (**worsened**) | 42.50–43.00 → 66.60–2003.80 (**worsened**) | 52.80–53.60 → 72.60–2004.40 (**worsened**) |
| 100KB | open-cold | 20 | 43.87–44.00 → 83.21–1601.63 (**worsened**) | 35.10–35.50 → 65.50–1990.50 (**worsened**) | 41.30–41.50 → 88.00–2003.50 (**worsened**) | 200.60–200.70 → 385.90–2004.00 (**worsened**) |
| 100KB | warm-switch | 20 | 43.61–43.92 → 77.79–2000.87 (**worsened**) | 39.70–40.20 → 71.90–2002.20 (**worsened**) | 49.10–71.40 → 85.30–2005.50 (**worsened**) | 73.10–92.20 → 147.00–2006.00 (**worsened**) |
| 1MB | open-cold | 20 | 97.06–102.73 → 192.96–1456.22 (**worsened**) | 97.70–101.00 → 178.40–1017.20 (**worsened**) | 102.50–110.90 → 286.40–2004.20 (**worsened**) | 119.90–122.00 → 304.40–2004.30 (**worsened**) |
| 1MB | warm-switch | 20 | 113.77–115.45 → 233.66–1850.38 (**worsened**) | 107.40–110.60 → 205.20–2001.50 (**worsened**) | 142.10–142.10 → 359.60–2004.00 (**worsened**) | 150.70–169.20 → 361.80–2006.70 (**worsened**) |

The harness flags all three `warm-switch` p95 rows over the 33 ms budget (1MB `359.60–2004.00 ms`, 100KB `85.30–2005.50 ms`, 1KB `66.60–2003.80 ms`) and all `open-cold` p95 rows over the 150 ms budget in the new runs. Both runs on both sides log the expected `deleteFixtureTab ... internal (host_trash_paths): Error invoking remote method 'basalt:rpc': Error: Failed to move item to trash` cleanup note; it is not a benchmark failure.

## `editor-typing` paired metrics (`heavy-mixed`, previous final vs post-remediation, off-workspace `unfocused=1`)

Paired min–max ranges across the two archived runs per side (`t50-final-typing-r1/r2` for previous final `2de6c5926`; `t50-post-typing-r1/r2` for final post-remediation `820401fef`). Every cell is `previous final range → post-remediation range (direction)` over the five Rule 1 metrics. Directions use the [scorecard rules](../../conventions/performance-work.md#scorecard-rules) (lower is better; `improved`/`worsened` only when the whole range is below/above; `mixed` when ranges overlap or touch; `unchanged` when identical). Both sides had **0 timeouts in all 9 rows in all four runs**.

**Result:** **trade** (Rule 1: 11 improved, 8 worsened, 25 mixed, 1 unchanged cells across 45 row-metric cells — dispatch p95 improved on 7/9 rows (mixed on 2), frame p95 improved on 2/9 (mixed on 7, none worsened), while structural cost worsened on 8 cells: ranges/key on 3/9 rows, docBytes/key on 4/9 rows, builds/key on 1/9 row; never an improvement claim). **Gate verdict:** unchanged.

| Row (`scenario@sizeKB`) | Timeouts prev r1/r2 → post r1/r2 | dispatch p95 (ms) | frame p95 (ms) | builds/key | ranges/key | docBytes/key |
| --- | --- | --- | --- | --- | --- | --- |
| `prose-type@10KB` | 0/0 → 0/0 | 20.40–25.10 → 9.80–13.90 (**improved**) | 40.60–152.20 → 20.00–76.40 (mixed) | 1.20–1.27 → 1.20–1.27 (unchanged) | 135.5–136.5 → 134.0–135.8 (mixed) | 14,505–14,518 → 14,482–14,498 (**improved**) |
| `widget-adjacent@10KB` | 0/0 → 0/0 | 10.70–25.30 → 6.60–7.00 (**improved**) | 17.10–27.80 → 17.30–17.40 (mixed) | 1.00–1.13 → 1.13–1.13 (mixed) | 98.0–111.1 → 111.1–111.1 (mixed) | 10,704–12,132 → 12,132–12,132 (mixed) |
| `delete-burst@10KB` | 0/0 → 0/0 | 10.80–32.80 → 8.50–8.80 (**improved**) | 17.70–37.60 → 17.10–23.00 (mixed) | 1.00–1.13 → 1.13–1.13 (mixed) | 99.0–112.2 → 112.2–112.2 (mixed) | 10,532–11,936 → 11,936–11,936 (mixed) |
| `prose-type@100KB` | 0/0 → 0/0 | 10.60–98.00 → 5.90–7.70 (**improved**) | 17.80–261.70 → 17.50–22.00 (mixed) | 1.07–1.13 → 1.13–1.13 (mixed) | 115.2–141.7 → 141.7–141.7 (mixed) | 12,657–15,887 → 15,886–15,886 (mixed) |
| `widget-adjacent@100KB` | 0/0 → 0/0 | 32.10–46.60 → 6.80–8.90 (**improved**) | 49.10–71.60 → 17.10–17.50 (**improved**) | 1.00–1.07 → 1.13–1.13 (**worsened**) | 107.0–114.1 → 121.3–121.3 (**worsened**) | 11,865–12,657 → 13,446–13,447 (**worsened**) |
| `delete-burst@100KB` | 0/0 → 0/0 | 25.40–26.20 → 19.20–41.30 (mixed) | 62.80–110.90 → 60.20–63.30 (mixed) | 1.27–1.27 → 1.20–1.53 (mixed) | 111.6–138.4 → 147.1–266.6 (**worsened**) | 18,005–21,286 → 21,779–35,856 (**worsened**) |
| `prose-type@1024KB` | 0/0 → 0/0 | 32.90–52.90 → 24.90–27.20 (**improved**) | 73.20–204.20 → 116.20–126.30 (mixed) | 1.20–1.27 → 1.20–1.33 (mixed) | 103.9–123.9 → 119.9–128.6 (mixed) | 13,072–14,518 → 14,813–15,201 (**worsened**) |
| `widget-adjacent@1024KB` | 0/0 → 0/0 | 24.70–43.80 → 16.50–21.60 (**improved**) | 61.50–164.80 → 21.10–101.40 (mixed) | 1.00–1.33 → 1.20–1.33 (mixed) | 111.8–113.0 → 130.3–139.1 (**worsened**) | 13,324–13,692 → 15,212–15,950 (**worsened**) |
| `delete-burst@1024KB` | 0/0 → 0/0 | 19.50–44.50 → 22.60–31.60 (mixed) | 142.20–190.70 → 56.40–95.80 (**improved**) | 1.27–1.40 → 1.00–1.20 (**improved**) | 83.3–112.3 → 108.7–116.3 (mixed) | 12,968–13,890 → 13,414–14,587 (mixed) |

## Caveats

- All packaged runs launched silently on Hyprland workspace `2 silent` with no focus/workspace switching (XWayland `x11`, `--disable-background-timer-throttling`, `--disable-renderer-backgrounding`, `--disable-backgrounding-occluded-windows`). Off-workspace hidden-window compositor pacing can inflate frame-wait phases (TTI r1's 474.0 ms `frame1 start` wait; `note-open` r1's ~2000 ms hidden-window cadence). All numbers are verbatim measured values; nothing is invented, interpolated, trimmed, or cherry-picked.
- No A/B reverted-side comparison was included in this archive, so differences vs the previous final archive (especially `note-open` and probe latencies) are reported as paired measurements only; Rule 4 environmental or causal attribution is not made.
- `note-open` is paired against the previous final archive (both sides completed successfully), with explicit baseline labeling: all new ranges are worsened except one max cell (mixed); r1 hid behind ~2000 ms off-workspace frame cadence and r2 p50s were also slower than the previous final. No improvement claim is made.
- Isolated XDG profiles log the expected `host_trash_paths: Failed to move item to trash` note during fixture cleanup.
- Small-vault numbers are not used anywhere in this archive.
- Each archived detail `.md` is the verbatim per-surface report from that run (`tti-report.md`, `bench-note-open.md`, `bench-editor-typing.md`); each `.run.json` is the harness `run.json` metadata for that run (its `reportSha256` hashes the runner's watched combined-summary file from the same run).
- Archived files are listed in [`sha256sum.txt`](./sha256sum.txt); verify with `sha256sum -c sha256sum.txt` inside this directory.
