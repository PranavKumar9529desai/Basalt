# Basalt Plugin Leaf Lab

Showcase WASM component proving **ADR-049 custom main-pane leaves** end-to-end
(`apps/plugins/host/tests/leaf_lab_guest.rs` is the boot harness).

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

| Command                         | Effect                                              |
| ------------------------------- | --------------------------------------------------- |
| `basalt.leaflab:open-dashboard` | opens the dashboard via `ui::open-leaf`             |
| `basalt.leaflab:increment`      | bump the persisted counter, re-emit snapshot        |
| `basalt.leaflab:reset`          | zero the counter, re-emit snapshot                  |
| `basalt.leaflab:heartbeat`      | recompute the vault note count (on demand), re-emit |

## WIT 0.2.0 gaps this crate surfaced

1. **`ui::open-leaf` (now in 0.2.0)** — without it the plugin registers a leaf
   but cannot open it; the command above is the canary that it works.
2. **`ui::prompt` (now in 0.2.0)** — naming a bench session from the guest needs
   an input API; today input rides a vault note or storage key.
3. **No clock import — deliberate.** A wall-clock surface was dropped from the
   world: it is niche (one function, no real depth) and guests can get time
   themselves via WASI clocks. The snapshot therefore carries no timestamp;
   the frontend timestamps on receipt if it needs one.

## Build & install

```bash
scripts/platform/install-plugin.sh ~/Documents/obsidian apps/plugins/examples/leaf-lab --force
```

Restart Basalt (plugins are discovered at boot). The plugin loads, surfaced in
Settings → Community Plugins with its registered leaf.
