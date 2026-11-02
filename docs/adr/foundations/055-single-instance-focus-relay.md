# ADR-055: Single Instance — A Relaunch Focuses the Running Window

- **Status:** Accepted 2026-10-10 — implemented 2026-10-10.
- **Date:** 2026-10-10
- **Extends:** ADR-053 (Tauri 3-alpha + CEF Migration)
- **Layer:** `crates/basalt-napi/src/core/single_instance.rs` (new),
  `crates/basalt-napi/src/lib.rs`, `crates/basalt-napi/src/core/mod.rs`,
  `crates/basalt-napi/src/core/config.rs`;
  `apps/desktop/src/renderer/main.tsx` (frontend relay handler)

---

## 1. Context

Basalt died with SIGABRT whenever it was launched while another Basalt was
already running. The coredump named the site: `thread 'main' panicked at
crates/basalt-napi/src/lib.rs:381: error while running tauri application:
Runtime(WebviewRuntimeNotInstalled)` — the `.expect()` on
`Builder::run(...)`, and the release profile's `panic = "abort"` turns that
into a core dump with no visible message when launched from a desktop entry.

`WebviewRuntimeNotInstalled` is emitted at exactly one place in
`tauri-runtime-cef` (`runtime.rs`, `if cef::initialize(...) != 1`). Since CEF
120 the browser process runs a **process singleton keyed on
`Settings::root_cache_path`**, and `CefInitialize`'s own contract reads:
*"Returns false if initialization fails **or if early exit is desired (for
example, due to process singleton relaunch behavior)**. If this function
returns false then the application should exit immediately without calling any
other CEF functions."* Chromium's Linux implementation says the same in the
source: the second process sends its command line to the first and *"then
exits"*.

So the second launch is supposed to die quietly, and the first one is supposed
to notice — the callback for that is
`CefBrowserProcessHandler::OnAlreadyRunningAppRelaunch`. Tauri's runtime
implements that callback, but only to relay deep links
(`Message::Opened(url)`); a plain relaunch falls into its `// TODO: add event`
branch. Nothing focuses the existing window, and the second process hits the
`.expect()`.

Two tempting fixes were rejected:

| Option | Why not |
| --- | --- |
| `tauri-plugin-single-instance` | Its socket is created by plugin `initialize`, which Tauri runs *after* the runtime exists (`tauri/src/app.rs`: `R::new(runtime_args)?` before `initialize_plugins`). The losing process is already dead by then — the plugin cannot see the race it exists to prevent. |
| A per-process `root_cache_path` so both instances run | CEF protects the profile because concurrent instances corrupt it. Basalt compounds that: two live processes would both write `…redb`, the tantivy index and `.basalt/workspace.json` for one vault, and the app owns no locking for that. Multi-instance is a far larger change than the symptom warrants. |

## 2. Decision

Basalt is **single instance per user**, and a relaunch becomes a focus request
on the running window — the Obsidian model.

1. **Guard before the builder.** `run()` claims the slot at its very top,
   before `platform::init()` and before the Tauri builder exists. This is the
   only point where a relaunch can still be intercepted, because CEF
   initializes inside `Builder::build`.
2. **One transport, no platform seam.** The slot is a loopback TCP listener on
   `127.0.0.1:0` (ephemeral port) with its endpoint written to
   `<app_data_dir>/instance.json` (port + token, owner-only on unix). A
   relaunch reads the file, connects, echoes `FOCUS <token>` and exits 0. Loopback
   is the one transport that behaves identically on Linux, macOS and Windows,
   so the guard needs no `#[cfg]` windowing code; a dead port makes the connect
   fail, which makes a stale file self-healing — the same way Chromium leaves
   `SingletonLock` symlinks behind.
3. **Focus is relayed, not assumed.** The running instance's relay thread
   emits `app://instance-focus`; `main.tsx` answers with `show()` +
   `setFocus()` on the current window. A compositor that refuses the activate
   request still gets the window back on screen.
4. **A failed runtime init is reported, never fatal-by-panic.** The
   `.expect()` becomes an `eprintln!` naming the failure plus `exit(1)`, with
   the CEF case worded for what it usually means (a running instance or a stale
   profile). This is the backstop: if the guard is ever fooled (a relay thread
   that wedged, a profile moved out from under a live process), the process
   still dies honestly instead of aborting.

## 3. Shape as landed

```mermaid
sequenceDiagram
    participant U as User (2nd launch)
    participant P2 as basalt (2nd process)
    participant G as instance.json (app data dir)
    participant R as relay thread (1st process)
    participant W as frontend (1st window)
    U->>P2: launch
    P2->>G: read port + token
    P2->>R: FOCUS <token>
    P2->>U: exit 0 ("focusing it")
    R->>W: emit app://instance-focus
    W->>W: show() + setFocus()
```

- `core/single_instance.rs`: `acquire()` returns
  `Acquired::{Owned(Primary), Unclaimed, FocusedRunning}`. The primary keeps the
  listener for the process lifetime and hands it to a dedicated thread in
  `setup()` (so the relay is live before the first paint and after `show()`);
  `FocusedRunning` exits the process.
- **CEF child processes are excluded.** CEF spawns its zygote, renderer, GPU and
  utility processes by exec'ing this same binary, and macOS helpers are separate
  executables beside it. A child that claimed or consumed the slot would take the
  browser's relay listener with it, so `acquire()` returns `Unclaimed` for any
  process carrying Chromium's `--type` switch, or running from a `… Helper`
  executable name. Chromium's own marker, no extra dependency.
- No platform code: `Ipv4Addr::LOCALHOST` + ephemeral bind covers all three
  targets. `app_data_dir_from_disk()` (already used by the pre-paint theme
  read) is promoted to `pub(crate)` so the guard needs no `AppHandle`.
- Windows release (`windows_subsystem = "windows"`) prints nothing on a
  relaunch — by design, the user sees the existing window focus instead.

## 5. Consequences

- **Positive:** the SIGABRT class is gone. A relaunch is a one-line message and
  a focus change; the CEF singleton backstop can no longer kill the process.
- **Positive:** the guard is testable by hand — `instance.json` holds a live
  port, `nc 127.0.0.1 <port>` with the token reproduces the relay.
- **Negative / ceiling:** the guard trusts its own relay thread. If the primary
  is alive but its relay thread wedged, a relaunch falls through to CEF, which
  then fails the second process — now as `exit(1)` with a message rather than
  SIGABRT.
- **Negative / ceiling:** the token is only as secret as the user's app data
  directory, which is the same trust level CEF itself uses for the profile.
  A local user who can read the file can trigger a focus event; nothing more.
- **Not addressed:** deep links still arrive through tauri-runtime-cef's own
  relaunch callback; this change deliberately does not touch that path.
