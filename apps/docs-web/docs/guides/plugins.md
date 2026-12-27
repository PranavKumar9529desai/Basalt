---
sidebar_position: 20
---

# Plugins

Basalt runs community plugins as sandboxed WebAssembly components. A plugin is
compiled to `wasm32-wasip2`, declares the capabilities it needs in a manifest,
and runs inside a native wasmtime host with per-plugin memory and time limits.
Plugins can add commands, ribbon buttons, status-bar items, notices, prompts,
side dock views, custom main-pane leaves and CM6 editor extensions, and can
read and edit vault content through host APIs.

Basalt plugins are not Obsidian JavaScript plugins. They use the host's
WebAssembly contract (WIT API `0.2.0`). There is no in-app marketplace, plugin
search, install button or uninstall button, and plugins are not installed by
default. The examples under `apps/plugins/examples/` are reference guests, not
preinstalled features.

For the authoring contract, manifest rules and host API reference, see
[Building Plugins](./plugins-building.md).

---

## Installing a plugin

Plugins are discovered only from the vault's own plugin directory:

```text
<vault>/.basalt/plugins/<plugin-id>/
  manifest.json      # required; id must match <plugin-id>
  plugin.wasm        # required; wasm32-wasip2 component
  ui/index.html      # optional; bundled custom-leaf UI
  data.json          # optional; created by the plugin's KV storage
```

The directory name must equal the manifest's `id`; a mismatch fails that
plugin at discovery.

The sanctioned install path is the repository script:

```bash
scripts/platform/install-plugin.sh <vault> <plugin-crate-dir> [--force] [--no-build]
```

- It reads `id` from `manifest.json`, builds the crate for `wasm32-wasip2`
  unless `--no-build` is passed, and builds `ui/` with `bun` if the crate has
  `ui/package.json` and either has no `ui/dist` or `--force` is used.
- It copies `plugin.wasm` and `manifest.json`, plus either `ui/dist` or a
  single `ui/index.html` if the crate ships UI files.
- Reinstalling over an existing install asks before overwriting unless
  `--force` is passed.

Plugins are scanned **only at boot**. After installing, replacing or removing
files under `.basalt/plugins/`, restart Basalt. There is no hot install.

---

## Community plugins settings

Open **Settings → Community plugins** to see the plugin roster. The section
shows the installed plugin count and a **Reload** button, and one row per
plugin:

- plugin name and version (`v` followed by the manifest version);
- a status badge: **Loaded**, **Disabled** or **Failed**;
- for a failed plugin, the failure reason as an error line;
- capability badges for every capability declared in the manifest;
- an enable switch backed by the host.

The Reload button asks the host for the current roster again; discovery of new
plugin directories still happens at boot. Turning a plugin off runs its
`deinit` lifecycle call and drops its event subscriptions. Turning it back on
loads it again.

When `.basalt/plugins/` has no installed plugins, the section shows:

> No community plugins installed. Place plugin directories in `.basalt/plugins/`.

Plugin host log lines are prefixed `[plugin]` in the terminal where Basalt was
started.

---

## What plugins can do

### Declared capabilities

Every capability must be listed in the plugin's `manifest.json`. Calls are
checked against that grant at the host boundary; a call the plugin did not
declare is rejected or ignored with a warning.

| Capability | Grants |
| :--- | :--- |
| `vault:read` | Read a note, list notes under a folder, check whether a vault path exists. |
| `vault:write` | Write, create, delete and rename notes through the vault write lane. |
| `metadata:read` | Frontmatter fields, all tags, backlinks and outgoing links. |
| `editor:cm6` | Register declarative CM6 editor extensions (`keymap` and `block-widget`). |
| `ui:register` | Commands, ribbon icons, status-bar items, notices, prompts, modals, dock views and custom leaves. |
| `net:http` | Make host-mediated HTTP requests. |
| `storage:kv` | Per-plugin persistent key-value storage under the plugin id. |
| `search:query` | Query the vault search index and receive matching paths. |

`events` and `logging` are available without a capability entry.

For fallible calls (vault reads and writes, HTTP, search, prompt, open-leaf),
a missing capability returns an error to the plugin. Infallible calls degrade:
they log a warning and return an empty value, `false` or no-op. Missing
`ui:register` on `prompt` and `open-leaf` returns an error. A plugin cannot
open a leaf type it did not register itself.

### Contributions

A loaded plugin can contribute:

- **Commands** to the command palette, optionally with a Tabler icon. A
  palette command routes back to the plugin's `handle-command` export.
- **Ribbon icon** entries that invoke a command, **status-bar** text with a
  tooltip, **notices** (default timeout 3000 ms), a simple **modal** with an
  Ok button, and a single-line **prompt** dialog.
- **Dock views** registered with an id, title and icon. The native view host
  listens on the plugin's update channels and renders a string, a list of
  strings or a JSON payload; before data arrives it shows a "Ready for plugin
  updates" empty state.
- **Custom main-pane leaves** registered with a leaf type, name, supported
  extensions and icon, and opened with `open-leaf`. A leaf can use a bundled
  `ui/index.html` interface or the native fallback view, which renders the same
  kinds of payload with a header and an empty "Dynamic Leaf Container" state.
  Custom leaves stay mounted when hidden or moved between panes.
- **Editor extensions** registered declaratively: `keymap` bindings that
  invoke plugin commands, and `block-widget` fence renderers that claim a
  non-reserved fence tag and can supply a scoped wrapper class or sanitized
  HTML template.
- **Vault and metadata access**, **search queries**, **HTTP requests**, and
  **per-plugin key-value storage** persisted in the plugin directory's
  `data.json`.

### Events

Event delivery is in-memory and live-only: there is no history, replay or
cross-session queue. Subscriptions use exact event names, are de-duplicated,
and are dropped when the plugin is deinitialized or disabled.

- Plugins may subscribe to core events under the `vault:`, `workspace:`,
  `tabs:` and `settings:` prefixes. `vault:modify` is delivered.
- Plugins may only emit names under their own plugin-id prefix, for example
  `com.example.myplugin:item-imported`. Emitting under another prefix returns
  an error.
- The renderer emits `tick:second` every second while any plugin is loaded.

---

## Sandbox and limits

- **Runtime:** a shared wasmtime component-model engine with epoch
  interruption. A guest call gets roughly one second of execution by default
  before it is interrupted (100 ms epoch tick, 10-tick deadline), and each
  plugin store is capped at 64 MiB of WebAssembly memory by default.
- **WASI:** no preopened directories, environment variables or arguments are
  exposed; only vault APIs reach files.
- **Vault paths:** paths are vault-relative and validated on each call.
  Absolute paths, drive prefixes, `..`, empty/root targets and symlink escapes
  are rejected. Writes go through the normal vault write lane so caches,
  search indexing and recovery see them.
- **Concurrency:** each plugin has its own store and blocking host calls only
  occupy that plugin's store while they wait. A blocked prompt or HTTP call
  does not block other plugins.
- **Prompts:** `prompt` blocks the guest call until the user answers. If the
  dialog is not answered it times out after 120 seconds, and cancellation or
  timeout returns an error to the plugin.
- **Failure isolation:** a trap, panic or failed `init` marks only that plugin
  **Failed** with a reason; boot and other plugins continue. A broken
  dependency or dependency cycle fails just the affected plugins.
- **Network:** HTTP runs through the host's HTTPS client with a 10-second
  connect timeout and 30-second overall timeout. Request headers passed by the
  plugin are currently ignored.
- **Plugin UI sandbox:** a bundled custom-leaf `ui/index.html` renders in an
  iframe with `sandbox="allow-scripts"` and an opaque origin. The host does not
  inject a CSP into plugin UI documents and does not runtime-block remote
  requests from them; keeping the bundle self-contained and free of remote
  requests is part of the plugin contract.

### Contract limits

- WIT `0.2.0` has no clock import; guests can use WASI clocks for time.
- There is no automatic update mechanism for installed plugins.
- Plugins cannot add capabilities at runtime or access another plugin's
  storage.
- There is no Obsidian JavaScript plugin compatibility layer.
- There is no in-app plugin installation, removal or marketplace flow; manage
  files under `<vault>/.basalt/plugins/` and restart.

---

## Example plugins in the repository

These showcase guests live under `apps/plugins/examples/` and are installed
manually with the install script. They are useful references for the host
contract:

| Plugin id | Demonstrates |
| :--- | :--- |
| `basalt.clipper` | `ui:register`, `vault:read`, `vault:write`, `storage:kv`, `net:http`; URL clipping commands, including YouTube and web clipping into notes. |
| `basalt.views` | `ui:register`, `storage:kv`, `vault:read`; side dock view plus storage and view commands. |
| `basalt.metrics` | `ui:register`, `vault:read`; read-only event observer, status-bar word count and reading time, and a capability-boundary probe. |
| `basalt.pomodoro` | `ui:register`, `storage:kv`; React/Vite custom leaf UI bundled into `ui/dist`, commands and status updates. |
| `basalt.leaflab` | `ui:register`, `vault:read`, `storage:kv`; custom main-pane leaf driven by live event snapshots. |

See [Building Plugins](./plugins-building.md) for the WIT contract, manifest
fields, host API details and UI bridge protocol.

## Related

- [Building plugins](./plugins-building.md) — SDK workflow, host API and examples
- [Plugin manifest reference](../reference/plugin-manifest.md) — manifest schema and capability names
- [File formats reference](../reference/file-formats.md#basalt-vault--app-state-files) — `.basalt/plugins/` layout
- [Settings reference](../reference/settings.md) — plugin-related settings
