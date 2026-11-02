# ADR-053: WebKitGTK -> Tauri 3-alpha + CEF Migration

- **Status:** Accepted & In Progress (2026-10-08); branch `exp/tauri3-cef`
- **Supersedes:** the WebKitGTK-based rendering stack (no prior ADR — the
  stack was inherited from project start; this ADR is the first record of it)
- **Layer:** `crates/basalt-napi` (`lib.rs`, `platform.rs`),
  `apps/desktop/tauri.conf.json`, `apps/desktop/src/renderer/main.tsx`
- **Companion evidence:** `docs/performance-baseline.md`, `docs/CURRENT_WORK.md`

---

## Context

Basalt is an Obsidian-class desktop workspace: React frontend, Rust compute
backend (`crates/`), Tauri shell. Until 2026-10-08 the Linux webview was
**WebKitGTK** (Tauri's default on Linux via `wry`), and the recurring cost of
that choice dominated the bug list:

1. **Codecs** — no AV1/HEVC; media notes and video embeds needed fallbacks.
2. **HTML5 drag** — drag-and-drop bugs that Chromium-based apps did not have.
3. **Backspace key-repeat stalls** — an IME/key-repeat stall on long notes.
4. **Boot UI-thread starvation** — WebKitGTK's startup competed with the Tauri
   main thread during boot.
5. **`asset://` media serving quirks** — non-standard behavior serving vault
   media.
6. **Version variance** — WebKitGTK is a distro-managed library; the same
   binary behaved differently on different Linux machines.

The bar in `AGENTS.md` is "Obsidian, then beat it". One engine/version/codecs/
GPU path on every machine is worth more than any single feature the platform
webview offers; every option that keeps a distro-dependent engine keeps
bugs 1–6.

## Decision drivers (ranked)

1. **One engine, version, and GPU path on every machine** (bugs 1–6 are all
   instances of "engine variance").
2. **Rewrite surface** — Basalt is ~60 Tauri commands (`commands/*`), the Rust
   compute crates (`basalt-vault`, `basalt-parser`, `basalt-search`,
   `basalt-tables`, …), a Rust wasm plugin host, and a TS app layer written
   exclusively against `@tauri-apps/api`. A migration that invalidates that
   surface is not a migration, it is a rewrite.
3. **Correctness of replaced bugs, measured at real vault scale** (≥25k notes).
4. **Alpha stability acceptable while the experiment is branch-local** —
   `main` untouched, rollback is a checkout.

## Evaluated options

### A. Stay on WebKitGTK (status quo) — rejected

Every fix is per-bug and per-distro. Bugs 2, 3, 5 showed no upstream traction
at evaluation time. Fails driver 1 outright.

### B. Tauri stable (wry) on Linux — rejected

`wry`'s Linux backend is WebKitGTK by design; a Tauri version bump does not
change the engine. Equivalent to option A.

### C. Electron — rejected, but seriously

Electron also gives Chromium, so driver 1 would be satisfied. Blockers:

1. **The entire backend is Rust.** Electron's main process is Node; the 60+
   commands and all compute in `crates/` would have to survive as a sidecar
   process behind a custom IPC protocol that does not exist today.
2. **Every frontend call site changes.** `invoke()` becomes
   `ipcMain`/`contextBridge` across the whole app; events, dialog, clipboard,
   opener plugins all rewritten to different contracts.
3. **Plugin ecosystem is JS-only**; the wasm plugin host (`plugins/host/`) is
   Rust with Tauri port adapters.
4. Packaging/signing/sandbox tooling duplicated.

Electron is the right tool for a JS-first codebase. Basalt is a Rust-first
codebase with a thin TS shell; moving the shell to a runtime whose main
process is JS inverts the architecture the backend was built for.

### D. Tauri 3 alpha + `tauri-runtime-cef` — chosen

`tauri-runtime-cef` is a drop-in Tauri runtime whose backend is CEF (Chromium
Embedded Framework). Decision drivers:

1. **Chromium engine** — same version we pin (CEF 152.3.0 / Chromium 152),
   same GPU path, on every machine, not distro-bound. Satisfies driver 1.
   **Correction (2026-10-22, ADR-084):** the original claim "same codecs
   (AV1/HEVC)" is **false** for the distribution this project actually ships.
   `download-cef` fetches the public CDN's open-source-codec build
   (`archive.json` → `"type": "minimal"`), and `libcef.so` holds VP9/AV1/FLAC/
   Opus decoder identifiers with **zero** H.264/AAC ones; HEVC has no Linux
   decoder in Chromium at all. AV1, VP9, VP8, MP3, FLAC, WAV, Ogg/Opus and the
   PDF viewer are present; H.264/AAC are not. The migration decision stands on
   its other drivers (see ADR-084 §Context for the measured evidence and
   `docs/asset-formats-plan.md` §Deferred for how parity would be restored).
2. **Zero rewrite surface** — `invoke()`/events/plugins keep their exact
   contracts because the shell is still Tauri; only the runtime backend
   changed. Satisfies driver 2.
3. **Tauri 3-alpha is the only line `tauri-runtime-cef` supports** at the time
   of writing — the alpha is the cost of drivers 1+2, accepted under driver 4.

## Decision

On branch `exp/tauri3-cef` (off `bfd9f1f2`):

- `tauri` 3.0.0-alpha (lock: alpha.4) + `@tauri-apps/api` 3.0.0-alpha.2,
  `tauri-runtime-cef` 3.0.0-alpha (lock: alpha.5, CEF 152.3.0 / Chromium 152).
- Dialog plugin moved to `xdg-portal` (GTK3-free) to avoid the GTK3+GTK4
  process abort the old dialog caused under CEF.

## Consequences

### Positive (measured, Chromium 152, bench bin, 25k-note vault)

- note-open (100 KB): 239 → 76 ms
- search open-cold: 135 → 18 ms
- graph pan: 86 → 17 ms; zoom: 80 → 18.4 ms
- theme-carousel tap-storm: 739 → 406 ms
- The WebKitGTK bug list 1–6 disappears as a class.

### Negative / regressions accepted

1. **Fractional scale not propagated.** T3-alpha does not forward the
   compositor's fractional scale into CEF; Chromium additionally ignores
   `--force-device-scale-factor` on Ozone/Wayland
   (issues.chromium.org/40604649). Bridge: `platform::scale_factor()` feeds
   `--force-device-scale-factor`; a no-op on Wayland until upstream lands.
   TEMP-marked in `lib.rs`.
2. **White flash on window show** (the flash every CEF/Electron app has; fixed
   below).
3. **Graph drag stalls.** CEF `browser_info_manager` "Timeout of new browser
   info response" errors; pan/zoom work, the drag bench phase times out at
   30 s. Unresolved at time of writing.
4. **Alpha-churn risk** — the runtime is alpha; API breakage is expected and
   absorbed branch-locally.

## The white flash and its fix

Symptom: ~1 s of white before the dark splash. Known class, not Basalt-specific:

- CEF's `CefSettings.background_color` / `BrowserSettings.background_color`
  regressed in the 129–131 era (chromiumembedded/cef#3841, closed
  not-planned); they cannot be relied on to prevent the first white frame.
- Electron's identical bug and its resolution: electron#861 (maintainer's
  documented workaround: hidden window, show when ready), electron#2172,
  electron#42523 (regression despite the same workaround; still open).
- The flash has three independent sources: the native window's default white
  surface, Chromium's `RenderWidgetHostViewBase::background_color_` default
  before the renderer applies anything, and CEF Views' hardcoded white. Any
  one visible source is enough to flash.

**Fix (this branch):**

1. `tauri.conf.json`: main window is created `visible: false`.
2. `apps/desktop/src/renderer/main.tsx`: after the dark inline splash in `index.html`
   has painted (one rAF), `getCurrentWindow().show()`. The native and CEF
   white first frames are composited behind `visible: false` (the Electron
   pattern, made effective by our dark inline splash).
3. `lib.rs` setup additionally sets the renderer background via
   `WebviewWindowBuilder::background_color` and
   `Cef::with_settings(... background_color ...)` — belt-and-braces for the
   renderer's own background between show and first document paint. The value
   is the default dark surface token, not a per-user theme value;
   `ThemeProvider` mounts the user theme immediately after.

Cost: nothing is visible for ~0.3–0.8 s (previously a white frame); TTI is
unchanged because the splash no longer waits on `show()`.

## Migration / removal criteria

Move off the alpha (Tauri stable with a non-alpha CEF runtime, or revert to
WebKitGTK) when any of:

- the graph drag timeout is fixed upstream and re-measured clean at 25k;
- fractional scale propagation lands (issues.chromium.org/40604649);
- a stable, non-alpha `tauri-runtime-cef` ships.

Or merge forward when the branch's release bench suite matches
`docs/performance-baseline.md` and every workaround below is gone.

## Workarounds in code (all `TEMP:`-marked, all removable)

1. ~~`--disable-gpu-sandbox` + `SandboxPolicy::Disabled` in `lib.rs`~~ —
   **removed 2026-10-11.** The premise was a misread: the GPU process logs the
   Mesa `dri_gbm.so` EACCES line but renders through ANGLE→NVIDIA regardless of
   the sandbox (`WEBGL_debug_renderer_info` reports `ANGLE (NVIDIA …)` with the
   sandbox on, debug and release), and the 25k graph bench is identical with and
   without the workaround. Disabling it only dropped the renderer sandbox, so
   `lib.rs` now keeps Chromium's default (sandbox on).
2. **Manual navigate on standalone builds** (`lib.rs`, `TEMP EXPERIMENT`) —
   `tauri-runtime-cef` defers the real initial navigation until CEF acks the
   CDP document-start message it sends for the IPC init script; that ack never
   arrives for custom-protocol documents, so the browser sits on its inert
   placeholder (no `page_load_*` marks). Setup kicks `webview.navigate()` when
   `build.dev_url` is None. Dev (devUrl present) loads fine and is left alone.
3. `platform::scale_factor()` + `--force-device-scale-factor` bridge
   (regression 1).
4. Overlay backdrop blur sampling CEF's white default background — the
   document paints an explicit root background (`:root { background-color:
var(--sat-surface-1) }` in `apps/desktop/src/renderer/App.css`, plus `html, body,
#root` in the `index.html` splash style), so blur samples theme surface,
   not the browser default.

## Boot-path consequences (25k vault, measured)

- On standalone builds the initial navigation is kicked from setup (see
  workaround 2), which is why `page_load_started` lands ~500 ms spawn-relative
  instead of immediately after `window_ready`.
- Rust `boot_total` 386 ms (warm cache), dominated by
  `build_flat_tree` 305 ms — a full filesystem walk that runs on every warm
  boot even though redb already holds note metadata.
  **Superseded (2026-10-09, 359a3429 + ADR-038 revision):** the walk left the
  boot lane entirely — the warm tree is derived from redb by the cache-loader
  and the boot path's only probe is `cached_note_count`. Measured since:
  `boot_total` 16.9 ms.
- Frontend `Shell committed → first painted frame` 131 ms with no restored
  tabs, ~1.5 s with restored leaves (deferred hydration is the lever).
- Open design item (tracked in `docs/CURRENT_WORK.md`): hydrate the tree from
  redb in ms and reconcile in the background (mtime table) instead of a
  synchronous 25k walk.
  **Done (2026-10-09, 359a3429):** warm boot serves the tree from redb; the
  remaining hydrate gap is the event/timer handshake (ADR-038 §5), not the walk.
