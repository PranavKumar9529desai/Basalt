# Basalt Plugin Leaf Lab

Showcase WASM component proving **ADR-057 custom main-pane leaves** end-to-end
(`crates/basalt-plugin-host/tests/leaf_lab_guest.rs` is the boot harness).

## What it does

At `init()` the guest:

- `ui::register_leaf("basalt.leaflab.dashboard", "Leaf Lab Dashboard", [], "layout-dashboard")`
  — registers a main-pane workspace leaf (no file extensions; it opens by
  type like the graph view). The host records it in `PluginInfo.leaves` and
  emits `plugin://registry/leaf` to the webview, where `usePluginBridge`
  registers it in `leafRegistry`.
- Registers four commands and subscribes to `tick:second`.
- Emits a JSON snapshot onto the leaf channel (`basalt.leaflab:leaf:basalt.leaflab.dashboard`).
  `shared/PluginLeafHost` listens on exactly that channel, so an open
  dashboard re-renders on every host tick — the live even-driven update loop.

## Commands

| Command                          | Effect                                        |
| -------------------------------- | --------------------------------------------- |
| `basalt.leaflab:open-dashboard`  | **0.1.0 gap canary** — reports that no WIT path opens a custom leaf yet |
| `basalt.leaflab:increment`       | bump the persisted counter, re-emit snapshot  |
| `basalt.leaflab:reset`           | zero the counter, re-emit snapshot            |
| `basalt.leaflab:heartbeat`       | recompute the vault note count (on demand), re-emit |

## WIT gaps surfaced (feed the 0.2.0 world bump)

1. **No `ui::open-leaf`** — the plugin cannot open its own main-pane leaf, and
   no core command lists registered custom leaves. The leaf registers but is
   reachable only via `openView(leafType)` from the frontend.
2. **No clock import** — the snapshot's `refreshedAt` is a static label; a real
   timestamp needs a time API (same gap as the clipper's `clipped_at`).
3. **No `ui::prompt`** — naming a bench session from the guest needs an input
   API; today input rides a vault note or storage key.

## Build & install

```bash
scripts/install-plugin.sh ~/Documents/obsidian crates/basalt-plugin-leaf-lab --force
```

Restart Basalt (plugins are discovered at boot). The plugin loads, surfaced in
Settings → Community Plugins with its registered leaf.