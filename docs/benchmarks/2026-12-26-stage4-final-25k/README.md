# Stage 4 Final Verification Archive (25k-note vault, packaged `VITE_BENCH=1`)

- **Spec:** GitHub issue #599, Stage 4 final integration gate #648 (T49)
- **Stage 4 head commit:** `a59c2404cdb63c50def3cdf744084c8a970b934d` (`fix(tests): drop removed views selector and update sash theme contrast test`)
- **Comparison baseline:** [`2026-12-25-stage3-25k/`](../2026-12-25-stage3-25k/README.md) (`6a74156cb`)
- **Date:** 2026-12-26
- **Runs per surface:** 2 (`r1`, `r2`)
- **Vault:** `/tmp/basalt-bench-vault-25k` (`25,000` notes, `5,405,903` bytes, `sha256=538fcfe751519d1695d5e8540729047e7e0ef705269232d80d4ae6a32161c5ba`, see [`vault-manifest.json`](./vault-manifest.json))
- **Launch path:** Packaged `apps/desktop/dist-packages/linux-unpacked/desktop` (`VITE_BENCH=1`, XWayland `x11`) launched silently onto Hyprland workspace `2 silent` via `hyprctl eval 'hl.exec_cmd(..., { workspace = "2 silent" })'` with no focus/workspace switching. All TTI runs report `document unfocused at layout (1=yes) = 1.0`.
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
| `open_note_bundle` 1.59 MB mean / p50 / p95 (ms) | 9.39–10.60 / 9.3–9.6 / 10.1–14.7 | 11.47–12.33 / 11.4–11.6 / 13.2–14.4 | slightly slower |
| `open_note_bundle` 1.59 MB UTF-8 integrity | `largeTextOk: true` | `largeTextOk: true` | pass |
| `refreshVaultTree()` mean / p50 / p95 (ms) | 49.00–50.87 / 46.1–47.5 / 59.1–79.8 | 53.63–55.61 / 51.9–53.1 / 57.5–78.8 | mixed / slightly slower p50 |
| Post-GC JS heap before refresh (MiB) | 42.59–42.64 | 35.57–35.58 | **improved** (−7.0 MiB) |
| Post-GC JS heap after refresh (MiB) | 59.40–59.44 | 38.02 | **improved** (−21.4 MiB) |
| Post-GC heap used delta after `refreshVaultTree()` (MiB) | +16.80–16.81 | +2.44–2.45 | **improved** (6.9× smaller) |
| Post-GC heap used delta after 1 extra refresh (KiB) | +6.3–10.0 | +7.7–10.8 | comparable (no leak) |

Zero-React eager preload is enforced by the production build gate (`assertCleanEntryPreload` / `apps/desktop/vite/chunks.test.ts`); `react-vendor` stays lazy and unloaded on boot into native views.

## `editor-typing` (`heavy-mixed`, 10/100/1024 KB, off-workspace `unfocused=1`)

- On `prose-type@10KB` (0 timeouts in both `r1` and `r2`), `dispatch p50` was **4.80–5.40 ms** (`p95` 6.70–8.60 ms), `frame p50` **16.50–16.60 ms** (`p95` 17.30–20.70 ms).
- The remaining 8 rows hit 10–12 `nextFrame()` timeouts per 15 samples due to off-workspace XWayland compositor pacing (`frame p50` 252.80–261.30 ms); `dispatch p50` stayed **2.70–11.00 ms**.

## `note-open` Obstruction (Verbatim Failure Archived)

Both `r1` and `r2` failed in `1KB/open-cold` with:

`ERROR: editor did not load 1024B note in time`

The verbatim `note-open-trace.md` recorded `ranges=75, widgets=5, eqMisses=0, toDom=1, measures=0` on rep 0 before hitting the 10 s timeout (`10011.00 ms`). That indicates the native Markdown editor did mount and render the note, while `openAndAwaitReady` in `apps/desktop/src/renderer/shared/benchmarks/noteOpen.ts` (outside T49 owned paths) wrapped `controller.onDocumentReady` after `await openFn()` / missed the readiness signal. Do not claim `note-open` / `warm-switch` numbers from this run; `noteOpen.ts` requires a follow-up fix.

Isolated XDG profiles also log the expected `host_trash_paths: Failed to move item to trash` note during fixture cleanup. Small-vault numbers are not used anywhere in this archive.

## Archived Files

All verbatim report files, probe JSONs, `*.run.json` metadata, and `vault-manifest.json` are listed in [`sha256sum.txt`](./sha256sum.txt); verify with `sha256sum -c sha256sum.txt` inside this directory.
