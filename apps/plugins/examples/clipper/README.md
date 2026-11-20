# Basalt Plugin Clipper

Flagship showcase plugin proving the full authoring surface for real-world I/O
(Phase 0.5): outbound HTTPS via `net:http` (YouTube oEmbed + raw pages),
structured note creation with YAML frontmatter via `vault:write`, and
cross-session state via `storage:kv`.

- Commands: `clipper:clip-youtube`, `clipper:clip-web`, `clipper:insert-timestamp`.
- The URL to clip is read from a vault note (`Clips/_url.txt`) — a
  human-editable input channel chosen at Phase 0.5 (`handle-command` routing
  carries only a command id; this guest never added a prompt flow).

## Build & install

```bash
scripts/platform/install-plugin.sh <vault> apps/plugins/examples/clipper
```

Restart Basalt (plugins are discovered at boot), then run a `clipper:*` command
from the palette.
