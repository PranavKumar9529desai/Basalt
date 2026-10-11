# CEF / Chromium: size, memory and speed — what is tunable, what is not

> Research note, 2026-10-10. Everything marked **measured** was measured on this
> machine (CachyOS, Hyprland/Wayland session with XWayland; the GPU process logs
> `Should skip nVidia device named: nvidia-drm`, so the VA-API path is live).
> Everything else cites its source.
>
> Companion to [ADR-053](../adr/053-tauri3-alpha-cef-migration.md). This document
> is deliberately *not* an ADR: it is a survey with a reliability verdict per
> option, so options can be picked one at a time and measured.

---

## 1. Where the bytes and the RAM actually go

### 1.1 Install size — now ~344 MB, and it cannot go much lower

Measured on `~/.local/lib/basalt`, before and after the strip landed in
`scripts/install-local.sh`:

| Component | Before | After | What it is |
| --- | --- | --- | --- |
| `libcef.so` | 1.43 G | **268 M** | all of Chromium/Blink/V8. cef-builds ships it *unstripped*; ~1.1 G was `.debug_*` + `.symtab`/`.strtab` |
| `locales/` | 50 M | **0.6 M** | 220 paks → `en-US.pak`. Nothing in Basalt sets `CefSettings.locale`, so the rest was never loadable |
| `basalt` (our release binary) | 38 M | 38 M | `lto="fat"`, `codegen-units=1`, `opt-level=3`, `strip=true`, `panic="abort"` already applied |
| `resources.pak`, `chrome_100/200_percent.pak`, `icudtl.dat` | 33 M | 33 M | load-bearing: CEF resource bundles, ICU data |
| `libvk_swiftshader`, `libEGL`, `libGLESv2`, `libvulkan` | 18 M | 18 M | software-GL fallback + GL bindings |
| **Total** | **1.5 G** | **~344 M** | |

**Ceiling.** The remaining ~344 MB is Chromium's `.text` + `.rodata` + `.data`
(~250 MB) plus mandatory resources. No runtime lever is left. The only further
reductions are (a) building CEF from source with `is_official_build` and a
reduced feature set — hours per release, pinned to a Chromium milestone — or
(b) downloading the runtime on first launch. Neither is worth it for a desktop
app whose entire pitch is instant launch; Obsidian's Electron install is in the
same ballpark.

Verification of the strip: on the stripped copy, `ldd -d -r` reports **no
undefined symbols**, `NEEDED`/`RUNPATH [$ORIGIN]` are intact, and the C API
entries the Rust bindings call (`cef_initialize`, `cef_execute_process`,
`cef_api_hash`, `cef_shutdown`) are all still exported. The staged copy under
`target/release` stays unstripped for crash triage.

### 1.2 Process model — one window, five processes

Observed on the running app (`pgrep -af`): browser process, two zygotes, a GPU
process, and a network-service utility process. That is Chromium's fixed
architecture, not something Basalt chose.

- The zygotes are fork parents; their RSS is largely copy-on-write with the
  browser, so "removing a process" saves less than its RSS suggests.
- Renderers are per-site. Basalt's frontend is one site, so the steady state is
  **one** renderer; plugin leaves (ADR-050 sandboxed iframes) can add
  out-of-process iframes → extra renderers.
- `--single-process` exists and collapses all of this, and it is the most
  requested "optimization" in CEF forums. **Not recommended**: it invalidates
  the sandbox, changes crash semantics (one renderer OOM takes the app down),
  and is a configuration Chromium does not test. Reliability: *low*.

### 1.3 What is already tuned in Basalt

| Lever | State | Where |
| --- | --- | --- |
| `panic="abort"`, LTO fat, strip, `opt-level=3` | on | root `Cargo.toml` `[profile.release]` |
| CEF strip + `en-US` locale only | **landed 2026-10-10** | `scripts/install-local.sh` |
| `CefSettings.background_color` | on — pre-document clear colour matches the theme, no white flash | `lib.rs` `run()` |
| `command_line_args_disabled` | on in release — a user cannot pass `--remote-debugging-port` to the shipped binary | runtime default (`!(allow_chromium_command_line_args \|\| is_dev())`) |
| `--no-first-run` | on | runtime default |
| GPU sandbox disable | **removed 2026-10-11** — was env-gated; unnecessary (the GPU process is hardware through ANGLE with the sandbox on) | `lib.rs` |
| Boot compute | preboot lane + generation-stamped stage; tree bytes off the invoke path | `commands/boot.rs`, ADR-054 |
| Window reveal | created `visible:false`, revealed after the themed splash paints, 3 s failsafe | `lib.rs` |
| Single instance | **landed 2026-10-10** — relaunch focuses the running window | `core/single_instance.rs`, ADR-055 |
| `--ozone-platform=x11` | **forced by the runtime on Linux** | `tauri-runtime-cef` `runtime.rs` |

That last row matters for planning: Wayland-native rendering is currently off,
and the runtime forces X11 because T3-alpha CEF does not propagate fractional
scale on Wayland (see the TEMP note in `lib.rs`). Any Wayland idea in §3
inherits that constraint.

---

## 2. How to read the flag catalogue

Chromium has **1,356 command-line switches and 3,102 feature flags** (Peter
Beverloo's list, generated 2026-08-02; canonical sources are
`content/public/common/content_switches.cc` and `content_features.cc`). Three
properties decide whether a flag is safe to ship:

1. **A wrong flag name is silently ignored.** Chromium logs the complaint to
   `chrome_debug.log`, not stderr. "We passed the flag" proves nothing — verify
   the effect, or grep the pinned milestone's source. CEF is pinned to a
   milestone (we are on `cef 152.3.0+152.0.6` → Chromium 152) and names are
   renamed/removed between milestones: **every flag below must be re-validated
   at each CEF bump.**
2. **`--disable-features` replaces, it does not merge.** A second occurrence
   overwrites the first. `tauri-runtime-cef` exposes `disabled_features` /
   `enabled_features` precisely to avoid this (they merge into CEF's own list).
   Use those, never a raw `command_line_arg`.
3. **`command_line_args_disabled` is a security feature, not a tuning knob.** In
   release, Chromium ignores switches from our own command line, so every option
   below must be set from Rust (`Cef::command_line_arg`,
   `Cef::disabled_features`, `Cef::javascript_flags`) — never from the shell,
   and never by flipping `allow_chromium_command_line_args` on.

Reliability grading: **high** = same behaviour on all three OSes and all driver
classes, failure mode is "no effect" · **medium** = correct but
machine/driver-class dependent, or changes behaviour some users will notice ·
**low** = can break rendering, security, or the app.

---

## 3. The catalogue

### 3.1 Size — done, nothing left to win

Covered in §1.1. Remaining ideas and verdicts:

| Option | Gain | Reliability | Verdict |
| --- | --- | --- | --- |
| Build CEF from source with `is_official_build` + feature pruning | 268 M → ~150 M | low | No. Hours per release, pinned milestone, and it breaks the cef-builds contract this migration depends on |
| Download the runtime on first launch | install → ~40 M | medium | No. First-launch experience is the thing we are optimising, and it adds a network dependency to boot |
| Drop `libvk_swiftshader.so` | 15 M | low | No. It is the software-GL fallback; on this machine the GPU process uses the NVIDIA driver through ANGLE with the sandbox on, but SwiftShader is still the fallback on GPUs/drivers that cannot. |

### 3.2 Memory and process count

| Option | What it does | Expected gain | Reliability | Verdict |
| --- | --- | --- | --- | --- |
| `--renderer-process-limit=N` | caps concurrent renderers | bounds the plugin-iframe growth case | medium | **Measure first.** With one frontend site this is near-zero today. Cap must stay > 1 or an OOP iframe that needs its own process gets forced into the main one — an isolation loss for ADR-050 leaves |
| Feature-flag pruning via `Cef::disabled_features` | removes whole subsystems: translation, optimisation hints, media router, interest feed, read-anything, privacy-sandbox, sync | the biggest single lever: less startup work, fewer background threads, less RAM per process | medium | **Yes, as a measured batch** — see §4 |
| Classic embedded-app switch set: `--disable-extensions`, `--disable-component-extensions-with-background-pages`, `--disable-default-apps`, `--disable-sync`, `--disable-background-networking`, `--disable-client-side-phishing-detection`, `--disable-component-update`, `--disable-domain-reliability` | removes subsystems an embedded app never uses | small but real; also removes background timers that wake the CPU | medium | Yes, bundled with the batch |
| `Cef::javascript_flags("--max-old-space-size=N")` | caps V8 old-space in the renderer | bounds renderer growth; a runaway React tree cannot eat the machine | medium | **Yes, with a measured number.** Too low and heavy surfaces (25k-node graph, Excalidraw) OOM with SIGTRAP in the renderer — the CEF forum has several such reports. Baseline the graph bench first |
| Small `cache_path`, `persist_session_cookies=0` | bounds on-disk Chromium cache | disk, not RAM | high | Optional; the profile already lives in the user cache dir |
| `--disable-dev-shm-usage` | avoids `/dev/shm` for shared memory | only matters in containers / tiny `/dev/shm` | high (Linux) | Only if a user reports it; harmless otherwise |
| `--single-process` | one process total | large | **low** | No. Breaks sandbox and crash isolation; untested configuration |
| `--no-zygote` | drops the zygote layer | moderate | low | No. Removes the fork-from-clean-parent property the sandbox depends on |
| Chromium "Memory Saver" / `--enable-low-end-device-mode` | discards background tabs, trims caches | n/a | low | No. Multi-tab browser concepts: with one live page there is nothing to discard, and low-end mode changes tile/image budgets and hurts canvas quality |
| `--disable-site-isolation-trials`, `--no-sandbox` | fewer processes, no sandbox | moderate | **low (security)** | No. ADR-050's plugin isolation and the CEF sandbox are load-bearing |

### 3.3 Responsiveness and speed

| Option | What it does | Expected gain | Reliability | Verdict |
| --- | --- | --- | --- | --- |
| `--disable-background-timer-throttling`, `--disable-backgrounding-occluded-windows`, `--disable-renderer-backgrounding` | stops Chromium throttling/deprioritising a window it believes is hidden — occluded by another window, or backgrounded on a timer | the one family with a *perceived latency* payoff: typing in a window half-covered by another must not run at idle priority | medium | **Yes.** Constants are in `content_switches.cc`; Electron users file the renderer-priority drop as the bug this fixes. Trade-off is explicit: we accept CPU use while merely occluded |
| `--enable-features=OverlayScrollbar` (Fluent on Win11) | scrollbars drawn by the compositor, not the main thread | less main-thread work per scroll of a 25k-row sidebar | medium | **Measure.** Widely used, but it is a rendering change — compare `dev:editor-benchmark` scroll phases before shipping |
| `--enable-features=VaapiVideoDecodeLinux` (+`--ignore-gpu-blocklist` if the blocklist refuses) | hardware video decode on Linux | direct CPU win on video embeds | medium | **Linux-only, env-gated at first.** VA-API behaviour is driver-specific (the Arch wiki threads are per-GPU recipes, and `--use-vulkan` vs `--use-gl=desktop` changes the outcome). Land behind `BASALT_ENABLE_VAAPI=1`, measure, then decide the default |
| `--disable-features=CalculateNativeWinOcclusion` | stops per-frame occlusion computation on Windows | small CPU win, Windows only | medium | Optional; same reasoning as the backgrounding family |
| `--enable-gpu-rasterization` / `--enable-oop-rasterization` | raster on the GPU | usually already on at this Chromium | medium | No. Setting what the default already gives is noise; check `chrome://gpu` before believing any claim |
| App-level work (virtualised lists, lazy leaves, WASM kernels) | our own cost | large | high | Out of scope here — `docs/performance-baseline.md` owns it |

### 3.4 What we deliberately do not touch

`--disable-web-security`, `--ignore-certificate-errors`,
`--allow-running-insecure-content`, permanently disabling the sandbox (the temporary env-gated workaround was
removed 2026-10-11 — it was unnecessary: the GPU is hardware with the sandbox
on), and `--remote-debugging-port` in
release. Each is either a security regression or a local workaround that would
become every user's default.

---

## 4. If we land one thing, land the feature-flag batch

Highest value/risk ratio: a curated `--disable-features` batch via
`Cef::disabled_features(...)` (which merges, per §2.2). Candidate set — each
entry is a subsystem a single-vault Markdown editor does not have:

```
translate, OptimizationHints, InterestFeedContentSuggestions,
MediaRouter, DialMediaRouteProvider, SidePanelPinning, ReadAnything,
PrivacySandboxAds
```

plus the classic switch set from §3.2 and the backgrounding flags from §3.3.

**Making it safe, in order:**

1. **Snapshot first** — and the app-level half already exists.
   [`performance-baseline.md`](performance-baseline.md) is the A/B harness:
   `tti-report.md` (spawn→painted), `editor-benchmark.md`,
   `bench-graph.md` at 25k, `bench-note-open.md`, `bench-search.md`,
   `bench-canvas.md` / `bench-drawing.md`, `cargo bench --workspace`.
   Run those before and after; they cover every surface a flag could visibly
   affect. The three metrics that file does **not** carry are Chromium-level and
   cost one line each — capture them in the same run:
   - process-tree RSS: `ps -o rss=,comm= -p $(pgrep -f basalt | tr '\n' ',')`, summed
   - process count: `pgrep -f basalt | wc -l` (one window ≈ 5)
   - install size: `du -sh ~/.local/lib/basalt`

   (`performance-baseline.md` records readings only, so those rows belong there
   once a reading exists; this list is the capture recipe until then.)
2. **One commit, one env kill-switch** (`BASALT_CHROMIUM_FLAGS_DEFAULT=0` restores
   upstream defaults) so a user report can be answered by flipping a variable
   rather than shipping a revert.
3. **Verify each flag is *recognised***, not just passed: run with
   `--log-severity=info` (or read `chrome_debug.log`) and confirm no
   "unrecognized feature" line for the names we rely on; re-check against the
   Chromium 152 sources at every CEF bump.
4. **A/B the visible surfaces** — `performance-baseline.md` already defines the
   set and its frame budgets: `dev:editor-benchmark`, `bench-graph` at 25k,
   `bench-note-open`, `bench-search`, one Excalidraw leaf, one plugin iframe
   leaf. If a surface gets slower or blank, bisect the batch — never ship it
   "mostly works".
5. **Measure with a plugin leaf open and a 25k vault**, not on an empty vault.
   The plugin-leaf case is where process count changes.

**Honest expected outcome.** Such a batch typically removes a few tens of MB and
some idle CPU wakeups, and shortens time-to-first-paint the way `--no-first-run`
already does. It does **not** halve memory. The halvings reported from
Electron/CEF tuning come from `--single-process` (rejected here) or from
app-level work — virtualised lists, lazy leaves — which Basalt already does.

---

## 5. Summary

| Goal | Best available lever | Status |
| --- | --- | --- |
| Install size | strip shipped CEF binaries + ship `en-US` only | **landed** (1.5 G → ~344 M) |
| Boot | preboot lane, stage state, off-invoke tree bytes, pre-paint window colour | **landed** (ADR-038/053/054) |
| Crash on relaunch | pre-builder single-instance relay | **landed** (ADR-055) |
| Memory ceiling | V8 heap cap + feature-flag batch + backgrounding policy | app-level baseline exists (`performance-baseline.md`); needs the 3 Chromium rows from §4 |
| Media / GPU | VA-API behind an env switch | same: measure against the existing surfaces, `BASALT_ENABLE_VAAPI=1` |
| Wayland-native | runtime forces `--ozone-platform=x11`; an upstream fractional-scale problem, not a flag problem | later, tracked separately |

Nothing in §3 is free: the flags that give the biggest memory numbers are
exactly the ones that remove isolation or the sandbox. The defensible path is
§4 — measure, batch, kill-switch, re-verify per CEF milestone.
