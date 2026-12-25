# Stage 3 Verification Archive (25k-note vault, packaged `VITE_BENCH=1`)

- **ADR:** [0153-v5-direct-wire-lifecycle-and-columnar-tree.md](../../adr/vault-runtime/0153-v5-direct-wire-lifecycle-and-columnar-tree.md)
- **Spec:** GitHub issue #599, Stage 3 integration gate #631 (T32)
- **Before commit (pre-Stage-3):** `5445a8dde` (`refactor(app-shell): keep host boot pure and deduplicate theme sync`)
- **After commit (Stage 3 head):** `6a74156cb` (`feat(vault): decode BTRE directly into versioned columnar tree index`)
- **Date:** 2026-12-25
- **Runs per side:** 2 (`r1`, `r2`)
- **Vault:** `/tmp/basalt-bench-vault-25k` (`25,000` notes, `5,405,903` bytes, `sha256=538fcfe751519d1695d5e8540729047e7e0ef705269232d80d4ae6a32161c5ba`, see [`vault-manifest.json`](./vault-manifest.json))
- **Launch path:** Packaged `apps/desktop/dist-packages/linux-unpacked/desktop` (`VITE_BENCH=1`, XWayland `x11`) launched silently onto Hyprland workspace `2 silent` via `hyprctl eval 'hl.exec_cmd(..., { workspace = "2 silent" })'` with no focus/workspace switching. All TTI runs report `document unfocused at layout (1=yes) = 1.00`.
- **Result:** **trade** (per [scorecard rules](../../conventions/performance-work.md#scorecard-rules): `open_note_bundle` 1.59 MB binary-body and painted TTI are `improved`; columnar `refreshVaultTree()` decode time, retained heap delta, and `invoke(boot)` round-trip are `worsened`; `get_vault_tree` IPC, small `open_note_bundle`, and `TTI (work)` are `mixed`)
- **Gate verdict:** unchanged (no threshold, phase, sampling rule, or assertion edited)

## Reproduction

- Tree / IPC / binary-body / heap probe (`t32_tree_ipc_probe.ts`, run twice per side against the packaged binary):
  - 30× `get_vault_tree` cached BTRE v4 bytes (`1,950,145` B)
  - 25× `open_note_bundle` small (`Bench Note 00001.md`) and large (`probe-1mb.md`, `1,590,013` B UTF-8 with non-ASCII/emoji, removed after probe; verified `largeTextOk: true`)
  - 20× `refreshVaultTree()` decode + install, with forced GC (`--js-flags=--expose-gc`) before, after, and after one extra refresh
- Packaged `bench:prod` surfaces (2 runs per side):
  - `bun run bench:prod -- --bench tti`
  - `bun run bench:prod -- --bench note-open --tier 1KB --tier 100KB --tier 1MB`
  - `bun run bench:prod -- --bench editor-typing`

## Tree, Binary-Body, IPC & Heap Probe (min–max across r1–r2)

| Metric | Before (`5445a8dde`, v4 JSON) | After (`6a74156cb`, v5 binary-body + columnar) | Direction |
| --- | --- | --- | --- |
| `get_vault_tree` payload bytes | 1,950,145 B | 1,950,145 B | unchanged |
| `get_vault_tree` IPC mean / p50 / p95 (ms) | 5.98–7.14 / 5.8–6.5 / 7.1–10.5 | 6.10–6.96 / 5.9–6.2 / 7.6–12.1 | mixed |
| Rust `get_vault_tree:cached-binary` total (ms) | 0.004 | 0.003 | improved |
| `open_note_bundle` small mean / p50 / p95 (ms) | 0.36–0.48 / 0.2–0.5 / 0.9–1.1 | 0.30–0.66 / 0.2–0.7 / 0.9–1.2 | mixed |
| `open_note_bundle` 1.59 MB mean / p50 / p95 (ms) | 26.73–27.45 / 24.7–26.0 / 34.3–34.9 | 9.39–10.60 / 9.3–9.6 / 10.1–14.7 | **improved** (2.6–2.9× faster) |
| `open_note_bundle` 1.59 MB UTF-8 integrity | `largeTextOk: true` | `largeTextOk: true` | pass |
| `refreshVaultTree()` mean / p50 / p95 (ms) | 41.53–44.30 / 40.6–41.0 / 50.9–52.8 | 49.00–50.87 / 46.1–47.5 / 59.1–79.8 | **worsened** |
| Post-GC heap used delta after `refreshVaultTree()` (MiB) | +12.36–12.40 | +16.80–16.81 | **worsened** (+4.4 MiB) |
| Post-GC heap used delta after 1 extra refresh (KiB) | +1.3–8.7 | +6.3–10.0 | mixed (no leak) |

## Boot TTI (min–max across r1–r2, off-workspace `unfocused=1`)

| Metric | Before (`5445a8dde`) | After (`6a74156cb`) | Direction |
| --- | --- | --- | --- |
| `TTI (webview)`: nav start → painted (ms) | 987.70–1046.10 | 919.80–938.90 | **improved** |
| `TTI (process, anchored)`: spawn → painted (ms) | 923.70–982.40 | 842.70–884.20 | **improved** |
| `TTI (work)`: nav start → layout done (ms) | 656.80–702.00 | 677.30–732.50 | mixed |
| `loader: invoke(boot)` round-trip (ms) | 19.60–20.30 | 31.10–50.30 | **worsened** |

## `note-open` (incl. `warm-switch` tab switch) & `editor-typing` Caveat

Because these runs stayed strictly off-workspace on Hyprland `2 silent` without changing user focus, XWayland compositor pacing triggered Chromium's frame-wait fallbacks on hidden-workspace frame waits:

- **`note-open` (`1KB`, `100KB`, `1MB` × `open-cold` / `warm-switch`):** Both before and after hit ~1000–2000 ms frame-wait cadence on most reps (`warm-switch` 1KB/100KB p50 2001.90–2003.20 ms on both sides; 1MB `warm-switch` p50 was 123.20 ms before r2 vs 123.70 ms after r2 when frame cadence unthrottled). Isolated XDG profiles also log the expected `host_trash_paths: Failed to move item to trash` note during fixture cleanup.
- **`editor-typing` (`heavy-mixed`, 10/100/1024 KB):** Total `nextFrame()` timeouts per run were `before r1=101, r2=0` and `after r1=10, r2=67`. On non-timed-out rows (`before r2`, 0 timeouts), `dispatch p50` was 3.30–17.30 ms and `frame p50` 16.50–26.20 ms; on `after r1` (10 timeouts in `widget-adjacent 10KB`), the other 8 rows had `dispatch p50` 5.90–9.10 ms and `frame p50` 16.10–22.10 ms.

Small-vault numbers are not used anywhere in this archive.

## Follow-up Note for Stage 4

`refreshVaultTree()` decode time (+5.1 to +6.9 ms p50) and retained heap delta (+4.4 MiB) increased with the new direct columnar `VaultTreeIndex` (typed columns + decoded string columns + separate link-key/path maps). Investigate column/map allocation optimization and `invoke(boot)` round-trip variance in Stage 4 rather than claiming a tree-decode win here.

## Archived Files

All verbatim report files, probe JSONs, `*.run.json` metadata, and `vault-manifest.json` are listed in [`sha256sum.txt`](./sha256sum.txt); verify with `sha256sum -c sha256sum.txt` inside this directory.
