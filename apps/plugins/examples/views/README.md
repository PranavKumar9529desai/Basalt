# Basalt Plugin Views

Showcase plugin proving plugins can register **Side Dock Views** (ADR-011 view
registry) combined with persistent `storage:kv` state.

- Registers the `basalt.views.dock` side dock view ("Plugin Dock View").
- Registers workspace commands to manage a tiny tracker whose state persists
  across disable/enable cycles and app restarts.
- Exercises `storage::keys()` iteration and `storage::delete()` eviction.

> Note: `ui::register-view` covers **dock** views; main-pane leaves arrive via
> `ui::register-leaf` (ADR-049).

## Build & install

```bash
scripts/platform/install-plugin.sh <vault> apps/plugins/examples/views
```

Restart Basalt (plugins are discovered at boot); trackers land in
`.basalt/plugins/basalt.views/data.json`.
