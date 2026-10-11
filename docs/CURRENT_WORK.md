# Current Work — Session Handoff

> Point a new session at this file: _"Read docs/CURRENT_WORK.md and continue."_
> Foundation docs (AGENTS.md, CONVENTIONS.md, docs/adr/NNN) auto-load; this file
> tracks the active workstream handoff.

---

## Active Workstream: WebKitGTK → T3-alpha + CEF Migration (2026-10-08)

### 1. Why

WebKitGTK on Linux was the recurring tax: missing AV1/HEVC, HTML5 drag
bugs, backspace key-repeat stalls, boot UI-thread starvation, `asset://`
media serving quirks, and version variance across distros. CEF (Chromium)
gives one engine/version/codecs/GPU path on every machine.

### 2. Where we are — branch `exp/tauri3-cef` (off `bfd9f1f2`)

Commits:
- `d24840ca` — exp(cef): Tauri 3 alpha + CEF runtime
- `45c625cb` — exp(cef): document temporary scale/sandbox workarounds
- `9bd486f2` — exp(cef): drop experimental comment marker
- `0d1dff7a` — style(search,palette): shared slim scrollbar + Obsidian prompt metrics
- `b728ea1b` — style(palette): route cmdk list through shared slim scrollbar

State:
- `tauri 3.0.0-alpha.4` + `tauri-runtime-cef 3.0.0-alpha.5` (CEF 152.3.0),
  `@tauri-apps/api 3.0.0-alpha.2`; `cargo check`, `bunx tsc --noEmit`,
  `bun run lint` all pass.
- Dialog plugin moved to `xdg-portal` (GTK3-free) to avoid the
  GTK3+GTK4 process abort.

### 3. What we measured (Chromium 152, debug bin, 25k-note cache — NOT release)

`/tmp/basalt-reports` (debug run, 2026-10-08 18:17) vs prod baseline:

Wins (faster interactive):
- note-open 100KB: 239→76 ms; search open-cold 4KB: 135→18 ms
- graph pan 86→17 ms; zoom 80→18.4 ms (measured with the sandbox workaround
  then in place; see §5 — the workaround turned out to be unnecessary, the GPU
  process is hardware either way)
- theme-carousel tap-storm 739→406 ms

Open regressions to fix:
- TTI webview 1951 ms (baseline 795 ms); rust `boot_total` 916 ms;
  graph open-cold 1619 ms (baseline 356 ms)
- Graph drag is broken: CEF `browser_info_manager` "Timeout of new browser
  info response" errors, GPU-pick `readPixels` path stalls, benchmark
  drag phase times out at 30 s. Pan/zoom work.
- ~~`window.devicePixelRatio === 1` although Hyprland reports `scale: 1.25`~~
  **fixed 2026-10-10.** The blocker was misdiagnosed as the Wayland
  no-op at issues.chromium.org/40604649. That bug is about native
  Ozone/**Wayland**, and `tauri-runtime-cef` forces `--ozone-platform=x11`
  on Linux unconditionally (`runtime.rs`, "Force X11 usage on Linux"), so a
  Wayland session presents an **X11/XWayland** surface where the switch is
  honoured. The real cause was `platform::scale_factor()` early-returning
  `None` whenever `WAYLAND_DISPLAY` was set — which disabled detection for
  exactly the Hyprland users who needed it. The gate is gone; the detected
  factor is now always forwarded.
  Measured: a 200 CSS px box rasterises at **200 device px** without the
  switch and **250 device px** with `--force-device-scale-factor=1.25`, i.e.
  1 CSS px == 1 logical px. Cost: one `hyprctl`/`wlr-randr`/`kscreen-doctor`
  probe (~26 ms) before CEF init.

### 4. Known UI deltas under CEF

Fixed in branch:
- Scrollbar: single `.basalt-slim-scroll` utility in `globals.css`,
  applied to ScrollContainer/search modal lists/quick switcher/dock
  search; cmdk default now uses it.
- Palette geometry per Obsidian `.prompt`: PaletteShell is top-80px,
  700px / 80vw width, 70vh max-height.

Still open (engine diff, not app logic):
- Overlay backdrop blur samples CEF's white default background — fix is
  an explicit `html, body { background: var(--sat-surface-1) }`.
- Editor caret positioning off vs Chromium line-box metrics.
- Under Wayland everything renders at DPR 1 on a 1.25 display.
  Workarounds for users: set Hyprland `monitor … scale: 2` (integer),
  or run on X11.

### 5. Active workarounds (marked in code with `// TEMP:`)

- ~~`BASALT_DISABLE_GPU_SANDBOX` gate in `lib.rs`~~ — **removed 2026-10-11.**
  Measured wrong: the GPU process renders through ANGLE→NVIDIA regardless of
  the sandbox (`WEBGL_debug_renderer_info` = `ANGLE (NVIDIA …)` with the
  sandbox on, debug and release), and the 25k graph bench is identical with and
  without the workaround. The Mesa `dri_gbm.so` EACCES line is a benign GBM
  probe, not a SwiftShader fallback. Disabling the sandbox only dropped the
  renderer sandbox — pure cost — so `lib.rs` now keeps Chromium's default.
- `platform::scale_factor()` + `--force-device-scale-factor` bridge.

### 6. Next step (this workstream)

Optimize TTI on the CEF branch:
1. ✅ Preboot mutex delay — root cause: `start_watcher` (notify's
   recursive inotify registration walks the whole vault tree, 557 ms
   serial on 25k notes) ran *inside* `perform_boot`, so `invoke(boot)`
   blocked on the preboot mutex for 304 ms. Moved `start_watcher` +
   `start_search_flusher` onto a background thread in `boot.rs`
   (`rust:watcher_setup` 557 → 0.1 ms; mutex wait 304 → 0.02 ms;
   `boot_total` 853 → 331–436 ms). Also moved `PROCESS_START.set()` to
   the top of `run()` so spawn-relative marks include `platform::init()`.
   Measured TTI (webview, 25k debug bin): median 681 ms over 5 runs
   (baseline runs the same day: 837.8 / 1006.5 ms) — first run under the
   800 ms target. Backend is no longer the gate: the webview frontend
   pipeline (bundle eval ~290 ms + React mount/paint tail ~250 ms) now
   is. `/tmp/basalt-reports/new/tti-run*.md` holds the 5-run sample.
1b. ❌ V8 boot flags — tested, rejected. Interleaved A/B/B ×5 on the
   same machine (TTI webview median / mean): control 728/706,
   `--always-sparkplug` 751/735, `--lazy-compile-dispatcher` 714/686.
   All sets overlap the control's own 637–751 ms spread — no
   distinguishable win. Two of the plan's proposed flags
   (`--concurrent-sparkplug`, `--concurrent-recompilation`) are already
   default-on in V8 15.2 (Chromium 152.0.7977.83, verified against
   flag-definitions.h), and `--parallel-compile-tasks` does not exist
   (real names: `--parallel-compile-tasks-for-lazy` /
   `-for-eager-toplevel`, both experimental-off). To re-test: add
   `.command_line_arg("js-flags", Some(flags))` on the Cef builder,
   passing `BASALT_JS_FLAGS` through.
1c. ✅ `get_vault_tree` hydrate deferred to idle — `useVaultTree` fired
   the ~550 KB decode + `setTreeNodes` re-render inside the
   Shell-committed → frame1 window. Now scheduled via
   `requestIdleCallback` (setTimeout(200) fallback), same idiom as
   Boot.tsx's chunk prefetch. Interleaved 5-run A/B against the
   committed binary: TTI median 669 / mean 675 ms (control 728/706 ms
   from the §1b session), final smoke run 664 ms.
   `/tmp/basalt-reports/tti2/{hydrate,banner}/tti-run*.md`.
1d. ❌ `//# allFunctionsCalledOnLoad` banner on the entry chunk — plugin
   built and measured WORSE: interleaved 5-run A/B TTI median 744 /
   mean 801 ms vs 669/675 without; bundle-eval slice +48 ms, one
   1111 ms outlier. V8's "use sparingly" caveat is real — most
   entry-chunk functions don't run during boot, so eager compile pays
   for dead work. Plugin removed. Future-build gotcha: env vars do NOT
   survive `scripts/with-limits.sh` → systemd-run (BASALT_COMPILE_HINTS
   silently no-op'd through `bun run build:debug:quick`); gate builds via
   `bunx tauri build --debug --no-bundle` directly.
1e. ⚠️ SUPERSEDED 2026-10-09 by `359a3429` — the setup()-entry walk thread described
   below no longer exists. That commit dropped the walk from the boot lane entirely:
   the warm path serves the sidebar from redb (`build_flat_tree` over the populated
   vault, no filesystem access), the cold path walks on the background
   `cache-loader`, and the boot path's only filesystem probe is
   `cached_note_count`. Kept for the record: the CEF-zygote placement constraint
   below is still true; `config::last_vault_path_from_disk()` was dead code
   and was deleted in `d8c0e814`.
   The 25k `fast_scan_flat_tree` (340–450 ms) used to run inside `perform_boot`,
   serialized against the `boot` invoke, then moved to its own `tree-walk` thread
   consumed via `rust:tree_walk_prestarted`. Placement was corrected once: it
   started at `setup()` entry — **after** CEF init, not at process start — because
   a pre-`CefInitialize` thread kills the CEF zygote.
   Measured 5 runs (then): `rust:boot_total` 350–460 → 65–101 ms.
   Open now: cold-vault and post-consume refresh still ride `vault://cache-ready`
   + the 2 s `useVaultTree` timer (missed-event hazard; `cd70f26f` added the
   `tree_published` fast path so warm/vault-switch hydrate at mount), and every
   refresh re-encodes ~25k rows in memory (the walk is gone) — see ADR-038 §5/§6.
   ✗ RESOLVED 2026-10-10 by ADR-054 (§6a below): the stage is re-readable state,
   the timer is deleted, and the bytes are a generation-keyed cache the
   loader/watcher lanes republish.
1f. ⚠️ Shared-machine measurement protocol (learned the hard way): two
   agents + one `target/debug/tauri` + one laptop. Concurrent builds
   overwrite the binary mid-run and produce empty logs; 5-run loops must
   validate each log is non-empty before counting it; CEF needs ~4 s
   between launches or it panics with `WebviewRuntimeNotInstalled`.
   `GPU process launch failed` ×6 appears in HEALTHY runs too (software
   fallback) — it is not a regression signal.
2. Shell-committed → first painted frame on the 25k restore (~130 ms
   now) — the hydrate half is done (1c); what remains is React render
   cost on the 25k restore, not yet mirrored from the 2026-10-06
   slim-boot approach.
3. Investigate graph open-cold 1619 ms (sim worker boot + first paint).
4. File/track upstream: T3 browser_info_manager timeout, fractional
   scale propagation.
5. Re-run bench suite on the release bench bin (`bun run build:bench`)
   for trustworthy numbers before comparing against
   `docs/performance-baseline.md`.

### 6. Landed 2026-10-09 (TTI-plan commits, `exp/tauri3-cef`)

Advisor-reviewed batch (audited against HEAD, three read-only advisors:
CEF-architecture claims, per-item correctness audit, docs ownership).
`d8c0e814` dead code (B2/B3) + one process-wide search flusher (G4) +
window-branch diagnostics (N1) · `d9ac9328` explicit `"label": "main"`
(N2), styles via `@workspace/ui/styles/*` export map (W3), dropped
`setTreeNodes` (W2) · `6822b55b` ADR-038 §2 diagram + stale-doc sweep ·
`506a169f` generation discipline: `set_vault` bumps
`indexing_generation`, `perform_boot` bails when superseded (N4),
`reindex_vault` rerouted off the command thread through
`start_fused_indexing` (G5 — a sync 25k walk froze the CEF message
pump), `core/search_indexer.rs` deleted (dead by the reroute) ·
`ff60b2fc` one search-install owner `ensure_search_installed` (B1 plus
the cold-boot gap the fix exposed), `BOOT_LOCK` for the plugin host
(P1), P3 doc fix · `9e7841d2` one tag authority — five divergent
tokenizers collapsed to `extract_metadata`, fixing frontmatter tags
being dropped from search on every save (G2) · `732ffa5f` watcher
callback batched (P2), mtime walk parallelized (G6a), folder-suggestion
cache off the keystroke path (G6b) · `d223303c` one `feed_tantivy` for
the two remaining batch loops (G3) · `4db14a8f` CEF sandbox disable
gated behind `BASALT_DISABLE_GPU_SANDBOX` (N6; root `dev` exports it —
the recorded baselines were measured with the sandbox off; **removed
2026-10-11, see §5**).

Boot-smoke verified at 25,024 notes (debug bin): warm `loaded_cache`
`boot_total` 56–63 ms; cold `cold_boot` 2.8 ms with search installed
and indexed (43 MB of tantivy segments); opt-in GPU run has no
`MESA-LOADER` failure (sandboxed default falls to SwiftShader —
`setup_enter` 645 vs 309 ms); no panics. The pre-existing
`browser_info_manager` timeout warnings remain (ADR-053 regression 3).

Still open from the plan: the lazy per-folder tree IPC (`list_dir`; kills the
per-refresh 25k-row re-encode), which wants its own ADR.

### 6a. Landed 2026-10-10 — ADR-054 boot-stage readiness

One generation-stamped `BootStage` in `AppState` replaced the five readiness
devices (PREBOOT slot, one-shot `cached_tree`, `cache-ready` event,
`tree_published` flag, 2 s `useVaultTree` timer):

- `setup()` claims `Booting{gen}` before the preboot lane spawns; the
  cache-loader lane publishes `Ready{gen, Arc<BootResult>}` **after** the
  generation-keyed tree bytes are in the cache (a no-vault boot and
  `set_vault` settle synchronously — they have no loader lane / publish
  inline). `boot` waits bounded (1 ms poll, 10 s cap) on `Booting` for its
  entry generation and falls through to an inline compute when no lane owns
  it; the old mutex block is gone.
- `vault::stage{generation, ready}` is the one readiness event, emitted
  inside the state transition (it can never precede the state it announces).
  The frontend hydrates on it only when the route loader's seed is empty.
- `get_vault_tree` serves the current generation's bytes as a cache (no
  destructive consume) and republishes its derive/walk fallback; the watcher
  lane republishes bytes + folder suggestions from the in-memory index on
  tree-changing batches (the 25k disk walk survives only while the index is
  empty). Invariant: stale-vault serving is structurally impossible — every
  read is generation-checked.
- Every invoke path slims the tree off `BootResult` (the `slim`
  special-case is gone; one shape now). The measured cost stands: ~5 MB of
  JSON on the boot invoke measured ~198 ms.
- 13 command-level transition tests (`commands/boot_tests.rs`) +
  `useVaultTree.test.ts` rewritten from timer behavior to stage behavior.
  `bun run lint`, `bunx tsc --noEmit`, `bun run lint:rust` (clippy -D
  warnings + cargo test --workspace) and the vitest suite all pass.
- Open follow-up: measured TTI/boot-smoke numbers for the landed shape are
  not yet recorded — the pipeline is structurally unchanged (no new
  synchronous work on the invoke path), but the debug-bin smoke run is due
  before the row in `docs/performance-baseline.md` claims parity.

### 6b. Upstream watch — tauri-apps/tauri (check periodically)

Reminder: periodically run — `gh issue view 16249 --repo tauri-apps/tauri`,
`gh api 'repos/tauri-apps/tauri/commits?sha=feat/cef&since=<last-check>'`,
and the crates.io version lists for `tauri-runtime-cef` / `cef`.

- **tauri-apps/tauri#16249** — our filed upstream bug: *"[bug][cef] Linux:
  keydown/keyup for browser-accelerator combos (e.g. Ctrl+Shift+T) never
  reach the renderer; no API to intercept or disable accelerator
  consumption"* (filed 2026-10-10). Open, no triage labels/comments yet.
  If maintainers engage with the direction (expose the existing
  `OnPreKeyEvent` handler / an accelerator-disable option), we implement
  the upstream PR — likely a `[patch.crates-io]` interim fork only if
  a fix is needed before upstream responds. **Do not remap the
  `Ctrl+Shift+T` theme-picker binding** — the keyup-recovery in
  `packages/keybindings` covers hold-to-repeat; quick-tap needs the
  native fix.
- State as of 2026-10-10: `tauri-runtime-cef` still at `3.0.0-alpha.5`
  (2026-10-01, no new release since our migration); only one commit on
  `feat/cef` since 2026-10-05 (`9d1a5b17` macOS-reopen fix, unrelated).
  `cef` crate is ahead (154.5.0 published 2026-10-07; we pin 152.3.0 via
  runtime-cef) — a runtime-cef release consuming 154.x is the next
  bump-watch item.
- Related open upstream issues to track for fixes that may land in the
  next runtime-cef alpha: #16189 (idle main-thread 100% CPU),
  #16205 (window maps despite `visible:false`), #16189/#16203 (WebGPU
  SwiftShader-only pick).

---

## Historical note

> The prior workstream (25k vault warm-boot ANR resolution, ADR-044
> leaf classification, slim boot, `VaultDb` redb incremental cache) is
> merged and recorded in git history; see commit log on `main` for
> the full record. This file now tracks the CEF migration workstream.
