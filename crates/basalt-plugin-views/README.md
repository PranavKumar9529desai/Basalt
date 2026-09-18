# Basalt Plugin Views

Showcase plugin proving plugins can register **Side Dock Views** (ADR-018 view
registry) combined with persistent `storage:kv` state.

- Registers the `basalt.views.dock` side dock view ("Plugin Dock View").
- Registers workspace commands to manage a tiny tracker whose state persists
  across disable/enable cycles and app restarts.
- Exercises `storage::keys()` iteration and `storage::delete()` eviction.

> Note: WIT 0.1.0 exposes `ui::register-view` for **dock** views only. A
> Main-Pane leaf registration API is a future WIT revision.

## Build

```bash
cargo build --target wasm32-wasip2 --release
# -> target/wasm32-wasip2/release/basalt_plugin_views.wasm
```

## Install

```bash
mkdir -p <vault>/.basalt/plugins/basalt.views/
cp target/wasm32-wasip2/release/basalt_plugin_views.wasm <vault>/.basalt/plugins/basalt.views/plugin.wasm
cp manifest.json <vault>/.basalt/plugins/basalt.views/manifest.json
```