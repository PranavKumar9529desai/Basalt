# Calendar plugin UI (self-contained leaf renderer)

Third-party-pluggable web UI for the `calendar` leaf. Builds to a single
inlined `dist/index.html` (JS + CSS, zero sibling assets) that the host
mounts in a sandboxed iframe — no app imports, no dev server, no node
builtins. The bridge contract (`src/bridge.ts`) rides `postMessage`
(`basalt:ready` / `basalt:emit` → host, `basalt:tab` / `basalt:event` /
`basalt:theme` ← host); event CRUD still flows through the WASM guest over
the existing `basalt.calendar:ui:mutate` channel.

```bash
bun install && bun run build   # emits dist/index.html (~500KB, FullCalendar)
```

`scripts/install-plugin.sh` copies `ui/dist/` to
`<vault>/.basalt/plugins/basalt.calendar/ui/` on install; the host resolves
`ui_dir` from `<plugin_dir>/ui/index.html` and mounts it in
`shared/PluginIframeLeaf`. No `ui/` dir = generic JSON host fallback.
