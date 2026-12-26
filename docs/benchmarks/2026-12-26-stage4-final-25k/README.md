# Stage 4 Final Verification Archive (25k-note vault, packaged `VITE_BENCH=1`)

- **Spec:** GitHub issue #599, Stage 4 final integration gate #648 (T49)
- **Stage 4 head commit:** `a59c2404cdb63c50def3cdf744084c8a970b934d` (`fix(tests): drop removed views selector and update sash theme contrast test`)
- **Comparison baseline:** [`2026-12-25-stage3-25k/`](../2026-12-25-stage3-25k/README.md) (`6a74156cb`)
- **Date:** 2026-12-26
- **Runs per surface:** 2 (`r1`, `r2`)
- **Vault:** `/tmp/basalt-bench-vault-25k` (`25,000` notes, `5,405,903` bytes, `sha256=538fcfe751519d1695d5e8540729047e7e0ef705269232d80d4ae6a32161c5ba`, see [`vault-manifest.json`](./vault-manifest.json))
- **Launch path:** Packaged `apps/desktop/dist-packages/linux-unpacked/desktop` (`VITE_BENCH=1`, XWayland `x11`) launched silently onto Hyprland workspace `2 silent` via `hyprctl eval 'hl.exec_cmd(..., { workspace = "2 silent" })'` with no focus/workspace switching. All TTI runs report `document unfocused at layout (1=yes) = 1.0`.
- **Result:** **trade** (per [scorecard rules](../../conventions/performance-work.md#scorecard-rules) and [review-standards Rule 1](../../conventions/review-standards.md#rule-1--full-paired-scorecard): boot TTI and retained heap are **improved**; `open_note_bundle` 1.59 MB mean (`11.47–12.33` vs `9.39–10.60` ms) and `refreshVaultTree()` p50 (`51.9–53.1` vs `46.1–47.5` ms) are **worsened**; `get_vault_tree` IPC is **mixed**)
- **Archive scope:** these numbers are from pre-remediation Stage 4 head `a59c2404c`, not current `main` (later remediation commits include the #650 note-open readiness fix `e232db7b9`). Superseded first by the frozen-main packaged 25k archive [`2026-12-26-final-main-25k/`](../2026-12-26-final-main-25k/README.md) (`2de6c5926`), and most recently by the post-remediation final archive [`2026-12-26-final-main-post-remediation-25k/`](../2026-12-26-final-main-post-remediation-25k/README.md) (`820401fefe`); see the latest archive for frozen-main packaged evidence and fresh post-fix `note-open`/`warm-switch` results.
- **Gate verdict:** unchanged (no threshold, phase, sampling rule, or assertion edited)

## Reproduction

- Tree / IPC / binary-body / heap probe (`t49_tree_ipc_probe.ts`, run twice against the packaged binary, same methodology as Stage 3 `t32_tree_ipc_probe.ts`):
  - 30× `get_vault_tree` cached BTRE v4 bytes (`1,950,145` B)
  - 25× `open_note_bundle` small (`Bench Note 00001.md`) and large (`probe-1mb.md`, `1,590,013` B UTF-8 with non-ASCII/emoji, removed after probe; verified `largeTextOk: true`)
  - 20× `refreshVaultTree()` decode + install, with forced GC (`--js-flags=--expose-gc`) before, after, and after one extra refresh
- Packaged `bench:prod` surfaces (2 runs each):
  - `bun run bench:prod -- --bench tti`
  - `bun run bench:prod -- --bench note-open --tier 1KB --tier 100KB --tier 1MB`
  - `bun run bench:prod -- --bench editor-typing`

## Boot TTI (min–max across r1–r2, off-workspace `unfocused=1`)

| Metric | Stage 3 (`6a74156cb`) | Stage 4 final (`a59c2404c`) | Direction |
| --- | --- | --- | --- |
| `TTI (webview)`: nav start → painted (ms) | 919.80–938.90 | 602.80–688.90 | **improved** (under 800 ms target) |
| `TTI (process, anchored)`: spawn → painted (ms) | 842.70–884.20 | 527.10–614.60 | **improved** |
| `TTI (work)`: nav start → layout done (ms) | 677.30–732.50 | 593.50–675.20 | **improved** |
| `loader: invoke(boot)` round-trip (ms) | 31.10–50.30 | 36.90–46.60 | comparable |
| Boot report JS heap used / allocated (MiB) | — | 45.5–46.5 / 63.8–64.4 | recorded |

## Tree, Binary-Body, IPC & Heap Probe (min–max across r1–r2)

| Metric | Stage 3 (`6a74156cb`) | Stage 4 final (`a59c2404c`) | Direction |
| --- | --- | --- | --- |
| `get_vault_tree` payload bytes | 1,950,145 B | 1,950,145 B | unchanged |
| `get_vault_tree` IPC mean / p50 / p95 (ms) | 6.10–6.96 / 5.9–6.2 / 7.6–12.1 | 7.19–13.31 / 6.8–7.7 / 10.9–12.6 | mixed (r1 max 163.7 ms spike) |
| Rust `get_vault_tree:cached-binary` total (ms) | 0.003 | 0.003–0.004 | comparable |
| `open_note_bundle` small mean / p50 / p95 (ms) | 0.30–0.66 / 0.2–0.7 / 0.9–1.2 | 0.48–1.42 / 0.4–0.9 / 1.0–7.0 | mixed |
| `open_note_bundle` 1.59 MB mean / p50 / p95 (ms) | 9.39–10.60 / 9.3–9.6 / 10.1–14.7 | 11.47–12.33 / 11.4–11.6 / 13.2–14.4 | **worsened** (mean/p50/p95 slower) |
| `open_note_bundle` 1.59 MB UTF-8 integrity | `largeTextOk: true` | `largeTextOk: true` | pass |
| `refreshVaultTree()` mean / p50 / p95 (ms) | 49.00–50.87 / 46.1–47.5 / 59.1–79.8 | 53.63–55.61 / 51.9–53.1 / 57.5–78.8 | **worsened** p50; p95 mixed |
| Post-GC JS heap before refresh (MiB) | 42.59–42.64 | 35.57–35.58 | **improved** (−7.0 MiB) |
| Post-GC JS heap after refresh (MiB) | 59.40–59.44 | 38.02 | **improved** (−21.4 MiB) |
| Post-GC heap used delta after `refreshVaultTree()` (MiB) | +16.80–16.81 | +2.44–2.45 | **improved** (6.9× smaller) |
| Post-GC heap used delta after 1 extra refresh (KiB) | +6.3–10.0 | +7.7–10.8 | comparable (no leak) |

`loadedScriptCount: 0` in `t49-final-probe-r*.json` is a custom-protocol artifact: builds served over the custom protocol emit no resource-timing entries, so the probe did not measure loaded chunks or scripts. `reactChunksLoaded: []` is likewise not a loaded-chunk measurement. Zero-React eager preload is proven by the production build gate (`assertCleanEntryPreload` / `apps/desktop/vite/chunks.test.ts`); `react-vendor` stays lazy and unloaded on boot into native views.

## `editor-typing` paired metrics (`heavy-mixed`, Stage 3 vs Stage 4, off-workspace `unfocused=1`)

Paired min–max ranges across the two archived runs per side (`t32-after-typing-r1/r2` for Stage 3 `6a74156cb`; `t49-final-typing-r1/r2` for Stage 4 `a59c2404c`), covering the five Rule 1 metrics for every available row.

| Row (`scenario@sizeKB`) | dispatch p95 (ms) S3 → S4 | frame p95 (ms) S3 → S4 | builds/key S3 → S4 | ranges/key S3 → S4 | docBytes/key S3 → S4 |
| --- | --- | --- | --- | --- | --- |
| `prose-type@10KB` (0 timeouts) | 13.30–20.60 → 6.70–8.60 | 56.20–263.40 → 17.30–20.70 | 1.20–1.33 → 1.07–1.20 | 139.8–153.7 → 125.9–139.5 | 14,627–16,224 → 13,031–14,628 |
| `widget-adjacent@10KB` * | 11.10–12.10 → 8.10–45.30 | 259.40–262.30 → 258.50–295.60 | 1.40–1.40 → 1.33–1.40 | 138.6–162.4 → 146.7–154.0 | 14,211–16,234 → 14,997–15,746 |
| `delete-burst@10KB` * | 8.90–18.50 → 8.20–10.40 | 38.20–259.40 → 258.50–260.70 | 1.07–1.33 → 1.33–1.40 | 116.2–145.3 → 137.1–145.3 | 12,030–15,043 → 14,261–15,043 |
| `prose-type@100KB` * | 5.90–7.50 → 5.30–6.40 | 19.10–256.10 → 255.50–256.60 | 1.13–1.60 → 1.40–1.40 | 141.7–194.1 → 175.0–175.0 | 15,861–21,643 → 19,592–19,631 |
| `widget-adjacent@100KB` * | 6.50–9.60 → 7.20–8.60 | 17.80–255.20 → 257.60–258.30 | 1.13–1.47 → 1.40–1.53 | 98.6–183.3 → 121.8–133.4 | 11,516–20,686 → 14,226–15,580 |
| `delete-burst@100KB` * | 17.70–17.80 → 8.10–17.10 | 43.50–268.00 → 258.40–267.50 | 1.40–2.07 → 2.07–2.40 | 161.3–323.3 → 227.6–316.7 | 25,210–43,750 → 40,067–43,810 |
| `prose-type@1024KB` * | 10.20–11.00 → 6.80–10.20 | 50.00–261.00 → 257.00–260.40 | 1.13–1.33 → 1.33–2.13 | 116.0–132.0 → 118.7–183.7 | 14,638–15,896 → 13,829–19,065 |
| `widget-adjacent@1024KB` * | 21.80–27.60 → 8.60–9.60 | 58.30–69.70 → 259.00–259.80 | 1.07–1.20 → 1.40–2.47 | 110.5–118.7 → 138.6–236.3 | 14,234–14,792 → 16,690–26,937 |
| `delete-burst@1024KB` * | 23.80–25.90 → 21.70–23.00 | 47.60–64.20 → 270.00–270.60 | 1.13–1.20 → 1.40–1.53 | 102.6–116.9 → 138.6–149.1 | 13,601–14,646 → 16,056–16,423 |

\* These 8 Stage 4 rows hit 10–12 `nextFrame()` timeouts per 15 samples in both runs from off-workspace XWayland compositor pacing. Their Stage 4 `frame p95` (and some Stage 3 ranges where timeouts occurred) measures the hidden-workspace frame cadence, not editor cost; structural telemetry is present in the archived JSON/Markdown reports for all rows, so no numbers are invented or interpolated. Only `prose-type@10KB` had zero timeouts in all Stage 3 and Stage 4 runs and is usable as a clean frame-pacing comparison.

## `note-open` Obstruction (Verbatim Failure Archived)

Both `r1` and `r2` failed in `1KB/open-cold` with the archived error:

`ERROR: editor did not load 1024B note in time`

`t49-final-note-open-r1.md` and `t49-final-note-open-r2.md` are the archived verbatim reports. No `note-open-trace.md` is archived in this directory or listed in `sha256sum.txt`, so this README quotes no trace counters; the failure was tracked under #650 and fixed after this archive in `e232db7b9` (`noteOpen.ts` now awaits lazy editor-controller registration). No packaged rerun is archived yet. Do not claim `note-open` / `warm-switch` numbers from this run.

Isolated XDG profiles also log the expected `host_trash_paths: Failed to move item to trash` note during fixture cleanup. Small-vault numbers are not used anywhere in this archive.

## Archived Files

All verbatim report files, probe JSONs, `*.run.json` metadata, and `vault-manifest.json` are listed in [`sha256sum.txt`](./sha256sum.txt); verify with `sha256sum -c sha256sum.txt` inside this directory.
