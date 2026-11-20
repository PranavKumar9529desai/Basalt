# Basalt Plugin Pomodoro — Ambient 3D Clock

First-party showcase plugin. Proves the full authoring surface end-to-end: a
WASM guest that owns logic, a bundled `ui/` leaf that owns pixels, and the
`postMessage` bridge between them (ADR-049 + ADR-050).

- **commands** — `pomodoro:open` (opens the leaf via `ui::open-leaf`),
  `pomodoro:start` / `stop` / `reset` via `ui::register-command`
- **custom leaf** — `ui::register-leaf` for `basalt.pomodoro.clock`, rendered
  by the bundled `ui/` bundle in a sandboxed iframe
- **settings** — duration, sound on/off, persisted via `storage:kv`, so a
  restart resumes the timer
- **events** — timer tick notifications via `events::emit`
- **UI affordances** — status-bar item and notices

The `ui/` bundle is a self-contained Vite app (`ui/src/{main.tsx, App.tsx,
bridge.ts, scene/, components/}`) built to a single inlined
`ui/dist/index.html`. It imports nothing from `apps/` or `packages/`; the host
mounts it in a `sandbox="allow-scripts"` iframe over `asset://` and bridges the
live `--sat-*` theme across `postMessage`. The host does not inject a CSP into
plugin documents, so remote requests are forbidden by the plugin contract
(ADR-050 §2.3), not blocked by the runtime.

## Build & install

```bash
scripts/platform/install-plugin.sh <vault> apps/plugins/examples/pomodoro
```

The installer builds the guest, syncs `plugin.wasm` + `manifest.json`, and
copies `ui/dist/` to `<vault>/.basalt/plugins/basalt.pomodoro/ui/`. Restart
Basalt, then run `pomodoro:open` from the palette.
