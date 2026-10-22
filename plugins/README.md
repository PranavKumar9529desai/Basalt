# Basalt Plugins — WASM Plugin Ecosystem

The WASM component-model plugin system (ADR-046/056/057). Plugins are compiled
to `wasm32-wasip2` components, gated by a capability manifest, and run sandboxed
in a wasmtime host (epoch interruption, per-store memory limits, fault
isolation). Architecture + wayfinder map:
[ADR-046](../docs/adr/plugins/046-wasm-plugin-host.md),
[ADR-048](../docs/adr/plugins/048-plugin-workbench-integration-and-runtime.md),
[ADR-049](../docs/adr/plugins/049-dynamic-plugin-leaf-types.md),
[`docs/wayfinder/plugin-system-map.md`](../docs/wayfinder/plugin-system-map.md).

## Layout

```
plugins/
├── sdk/                ← Guest SDK — canonical WIT (sdk/wit/plugin.wit) + generate_plugin!
│                          macro. Members of the root workspace.
├── host/               ← wasmtime host runtime: discovery, capabilities, lifecycle,
│                          host functions → app ports. Members of the root workspace.
├── template/           ← Copy-me starter for a new plugin (standalone workspace)
├── examples/           ← First-party showcase guests (standalone workspaces):
│   ├── clipper/        ←   net:http → vault:write (flagship; YouTube + web clipping)
│   ├── views/          ←   side dock view + storage:kv tracker
│   ├── metrics/        ←   read-only events::on observer, capability-boundary proof
│   ├── pomodoro/       ←   commands + status bar + notifications
│   └── leaf-lab/       ←   custom main-pane leaf (ADR-049, live host updates)
└── harness/
    └── rogue/          ← T18 security-harness attack guests (3 builds by cargo feature)
```

`plugins/sdk` and `plugins/host` are members of the root `[workspace]` (alongside
`crates/basalt-*` and `apps/tauri/src-tauri`); a `cargo test --workspace` /
`cargo clippy --workspace` covers them. The guest crates (template/examples/
harness) are **standalone workspaces** — each has its own `Cargo.lock` and is
built for `wasm32-wasip2`, so they are NOT part of the root workspace and need
their own lint/test pass (see Verification).

## The contract

- **One WIT, one source of truth:** `plugins/sdk/wit/plugin.wit` (package
  `basalt:plugin@0.2.0`). `generate_plugin!()` embeds it into every guest at
  macro-expansion time; the host `bindgen!` reads the same file. Both sdk and
  host declare `cargo:rerun-if-changed` so a WIT edit cannot ship a stale world.
- **Capabilities:** each plugin declares needed capabilities in `manifest.json`
  (`vault:read`, `vault:write`, `storage:kv`, `net:http`, `ui:register`, …);
  the host enforces them at the seam (plugin ports in `plugins/host` →
  `App*Port` adapters in `apps/tauri/src-tauri`). A plugin never gets what it
  did not declare.
- **Discovery:** the host finds plugins only under `<vault>/.basalt/plugins/<id>/`
  where the directory name MUST equal the manifest `id`. Version + capability
  mismatches fail closed.

## Authoring

Follow the [`template/`](./template/README.md) and the authoring guide
[`docs/wayfinder/INSTRUCTIONS_FOR_PLUGIN_DEVELOPMENT.md`](../docs/wayfinder/INSTRUCTIONS_FOR_PLUGIN_DEVELOPMENT.md),
which enforces a cleanroom rule: guests depend only on `basalt-plugin-sdk` +
`wit-bindgen` + standard crates — never on Basalt internals.

## Build & install

```sh
# build one guest for wasm32-wasip2 (standalone workspace)
cargo build --manifest-path plugins/examples/clipper/Cargo.toml --target wasm32-wasip2 --release

# or the sanctioned path: build + copy into a vault
scripts/install-plugin.sh <vault> plugins/examples/clipper
```

Plugins are discovered at boot; restart Basalt after installing.

## Verification

The root gate (`cargo clippy --workspace --all-targets -- -D warnings` +
`cargo test --workspace`) covers `plugins/host` + `plugins/sdk`. Lint the
guest crates individually (each is its own workspace):

```sh
for d in plugins/template plugins/examples/* plugins/harness/rogue; do
  cargo clippy --manifest-path "$d/Cargo.toml" -- -D warnings
done
```

`bun run lint:rust` wires the workspace gate; extend it if you add another
guest crate.
