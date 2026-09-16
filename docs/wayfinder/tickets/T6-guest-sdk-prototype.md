---
status: closed
assignee: pranav
blocked_by:
created: 2026-09-16
map: ../plugin-system-map.md
---

# T6 — Guest SDK: minimal plugin authoring experience

## Question

What is the smallest plugin a Rust author can write against `basalt:plugin@0.1.0`?

Build a throwaway sample plugin (command + settings + one ribbon icon) using the generated guest bindings — the companion `basalt-plugin-sdk` crate (guest bindings + helpers, lockstep with the WIT world). Measure:

- Source lines for the sample
- Build command (`cargo build --target wasm32-wasip2`)
- Component size
- What a `cargo new`-style scaffold looks like

**Resolve:** the SDK crate shape, the minimal sample plugin, and the author-facing quickstart the repo will document. Note: editor surfaces depend on the T4 bridge outcome — the sample stays command/settings/ribbon until then.

## Resolution

**Closed 2026-09-16 — verified end-to-end.** A wasmtime-48 host (`tmp-plugin-sdk/verify/`, throwaway + gitignored) instantiates the sample
component and drives its `plugin` exports. Full lifecycle proven:

```text
component size: 80666 bytes
init:        registered 1 commands, 1 ribbon icons, 3 log lines
handle-cmd:  1 notice, 2 storage ops
all assertions passed
```

Boot → `init` (registers a command + ribbon icon, reads a setting, logs),
user trigger → `handle-command` (lists notes, writes a setting, shows a
notice, logs), disable → `deinit` (logs). All host-import dispatch counters
asserted; the guest SDK is mechanically sound.

### Findings locked in (fuller notes in architecture doc §7)

1. **Guest toolchain is plain `wit-bindgen` + wasm32-wasip2** — `wit_bindgen::generate!` at crate top, `crate-type = ["cdylib"]`, no
   cargo-component. 48-line sample → 80.7 KB component. This IS the SDK shape:
   the `basalt-plugin-sdk` crate is just wit-bindgen + helpers re-exported.
2. **`handle-command` export is required** (T6 finding, option (a)) — host
   routes own-command triggers back to the plugin. Proven: the export resolves
   and dispatches today.
3. **wasmtime 48 host API footguns** (for Phase 0, noted so the host crate
   doesn't repeat them):
   - import instance names are versioned: `basalt:plugin/ui@0.1.0`, not
     `basalt:plugin/ui`
   - exports nest under the fully-qualified interface instance
     (`basalt:plugin/plugin@0.1.0` → `init`/`handle-command`/`deinit`);
     `get_typed_func` needs `ComponentExportIndex` drill-down, not a path string
   - `func_wrap` closures take `(StoreContextMut, Params)` with Params AS ONE
     TUPLE; returns must be unary tuples too; WIT `result<T,E>` returns are
     `Result<(Result<T,E>,), wasmtime::Error>` with the inner `Ok((Ok(v),))`
   - `define_unknown_imports_as_traps` fills the rest of the world — the
     host only implements what plugins actually use
4. **Storage round-trip works** — `set` then `get` across the boundary with
   `option<string>` types.

### Prototype artifacts (throwaway, all under `tmp-plugin-sdk/`, gitignored)

- `wit/basalt-plugin.wit` — corrected WIT source (preserved at
  `docs/research/plugin-systems/wit/plugin.wit`)
- `sample-counter/` — the 48-line sample plugin
- `verify/` — the wasmtime host + assertions

The corrected WIT at `docs/research/plugin-systems/wit/plugin.wit` is the
Phase 0 source; copying it into `crates/basalt-plugin-host/` and
`crates/basalt-plugin-sdk/` starts implementation.

## Context pointer

* 2026-09-16: T6 closed — the guest SDK is wit-bindgen + a plain wasm32-wasip2 build (no cargo-component), an 80.7 KB sample counter proves the full lifecycle against a wasmtime-48 host; corrected WIT at `docs/research/plugin-systems/wit/plugin.wit` is the Phase 0 source (see map).