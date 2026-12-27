---
title: "Plugin Manifest Reference"
description: "Reference for Basalt's sandboxed WebAssembly plugin system: install layout, manifest.json schema, capabilities, WIT contract and lifecycle."
section: reference
archetype: reference
order: 10
group: "Reference"
---
Reference for Basalt's sandboxed WebAssembly plugin system: installation layout, `manifest.json` schema, capabilities, the WIT contract (`basalt:plugin@0.2.0`), lifecycle, and runtime limits. Source of truth: `apps/plugins/sdk/wit/plugin.wit`, `apps/plugins/host/src/`, and `crates/basalt-napi/src/core/plugins/`.

---

## Installation Layout

Plugins are discovered only under the active vault's plugin directory:

```text
<vault>/.basalt/plugins/<plugin-id>/
├── manifest.json       # required
├── plugin.wasm         # required wasm32-wasip2 component
├── data.json           # optional per-plugin KV store (created on first save)
└── ui/
    └── index.html      # optional bundled leaf/view UI (also accepts built assets from ui/dist)
```

Rules:

- The directory name **must equal** the manifest `id`; a mismatch fails the plugin closed (`manifest id ... does not match directory name`).
- Discovery scans immediate subdirectories of `.basalt/plugins/` that contain `manifest.json`, sorted by directory name. Subdirectories without a manifest are ignored.
- A component must export the `basalt:plugin/plugin@0.2.0` interface with `init`, `deinit`, `handle-command`, and `handle-event`; missing exports mark it `Failed`.
- Plugins are discovered when the host boots for a vault (normally at vault open). There is no hot-reload watcher: after installing or replacing files while a host is already booted, restart/reopen Basalt so discovery runs again. The sanctioned installer is `scripts/platform/install-plugin.sh <vault> <plugin-crate>` (or `--no-build`/`--force`), which also copies `manifest.json` and bundles `ui/dist` or `ui/index.html` when present.

---

## Manifest (`manifest.json`)

```json
{
  "id": "basalt.example",
  "name": "Example Plugin",
  "version": "0.1.0",
  "minBasaltVersion": "0.2.0",
  "apiVersion": "0.2.0",
  "description": "What the plugin does",
  "author": "Author Name",
  "homepage": "https://example.com",
  "capabilities": ["ui:register", "vault:read", "storage:kv"],
  "dependencies": ["basalt.other"]
}
```

| Field | Type | Required | Default / validation |
| :--- | :--- | :--- | :--- |
| `id` | string | yes | Must match the containing directory name. |
| `name` | string | yes | Display name reported in `PluginInfo`. |
| `version` | string | yes | Stored/reported; discovery does **not** semver-validate `version` itself. |
| `minBasaltVersion` | string | yes (serde field) | Semver after trimming whitespace and a leading `v`. Empty/whitespace disables the check. Must be `<=` host app version (host default `0.2.0`); invalid or higher versions fail. |
| `apiVersion` | string | technically has default | Missing value defaults to `0.1.0`; empty string is normalized to `0.1.0`. Must have the **same major and minor** as host API `0.2.0`, so working plugins must set `"0.2.0"`. Older versions fail with a migration hint; higher versions fail. |
| `description` | string | yes | Required string (may be empty). |
| `author` | string | no | Defaults to `""`. |
| `homepage` | string | no | Defaults to `""`. |
| `capabilities` | array of strings | no | Defaults to `[]`. Every name must be one of the 8 known capabilities, otherwise the plugin fails discovery (`unknown capability`). |
| `dependencies` | array of plugin IDs | no | Defaults to `[]`. A missing/failed dependency fails the dependent transitively; dependency cycles fail the cycle members; ready plugins are ordered dependencies-first. |

Unknown JSON fields are ignored by the host's serde parsing (there is no `deny_unknown_fields`). There are no manifest keys for `isDesktopOnly`, setting tabs, or permissions beyond capabilities.

---

## Capabilities & Host Functions

The host enforces capabilities per WIT call. A denied `result<T, string>` call returns an error; denied infallible calls log a warning and return an empty/false value.

| Capability | Gates | Notes |
| :--- | :--- | :--- |
| `vault:read` | `vault::read-note`, `list-notes`, `path-exists` | Paths confined to vault; denied list/path-exists return empty/false. |
| `vault:write` | `vault::write-note`, `create-note`, `delete-note`, `rename-note` | Paths confined to vault. |
| `metadata:read` | `metadata::frontmatter`, `all-tags`, `backlinks`, `outgoing-links` | Paths confined to vault. |
| `editor:cm6` | `editor::register-extension(spec)` | Registers a declarative CM6 extension spec (`kind` + `json-payload`) through the app editor port. Plugins cannot ship editor JS. |
| `ui:register` | `ui::register-view`, `register-leaf`, `register-command`, `register-command-with-icon`, `open-leaf`, `prompt`, `add-ribbon-icon`, `add-status-bar` | `open-leaf` also enforces that the calling plugin registered that leaf. `ui::execute-command`, `show-notice`, and `show-modal` are **not** gated by this capability and pass through to the app registry/UI. |
| `net:http` | `net::http-request(url, method, body, headers)` | Request `headers` are currently ignored by the host port; response includes status, headers, body. |
| `storage:kv` | `storage::get`, `set`, `delete`, `keys` | Per-plugin KV store in `data.json`; values are strings. |
| `search:query` | `search::query(text, limit)` | Returns matching vault paths; default limit 20 when `None`; empty if search is unavailable. |

`logging::log-info`, `log-warn`, and `log-error` are ungated and write to the host's plugin log stream.

---

## WIT Contract (`basalt:plugin@0.2.0`)

Canonical WIT file: `apps/plugins/sdk/wit/plugin.wit`; host and guest bindings are generated from it.

### Exports (`plugin` interface)

| Export | Signature | When called |
| :--- | :--- | :--- |
| `init` | `func()` | Once after instantiation during boot/enable. |
| `deinit` | `func()` | On disable or shutdown (shutdown order is reverse dependency order). |
| `handle-command` | `func(command-id: string)` | When the app routes a command ID registered by that plugin back to it. |
| `handle-event` | `func(name: string, payload: string)` | For exact-name event subscriptions; subscriptions are dropped on deinit/disable and never delivered after. |

### Imports (host interfaces)

- **`vault`**: `read-note(path) -> result<string,string>`, `list-notes(dir: option<string>) -> list<string>` (recursive; `none` = whole vault), `path-exists(path) -> bool`, `write-note(path, content) -> result<_,string>`, `create-note(path, content) -> result<_,string>`, `delete-note(path) -> result<_,string>`, `rename-note(from-path, to-path) -> result<_,string>`.
- **`metadata`**: `frontmatter(path) -> result<map<string,string>,string>`, `all-tags() -> list<string>`, `backlinks(path) -> list<string>`, `outgoing-links(path) -> list<string>`.
- **`editor`**: `register-extension(spec: extension-spec)`.
- **`ui`**: `register-view(view-id, title, icon)`, `register-leaf(leaf-type, name, extensions, icon)`, `register-command(command-id, title)`, `register-command-with-icon(command-id, title, icon)`, `execute-command(command-id)`, `open-leaf(leaf-type) -> result<_,string>`, `prompt(title, placeholder: option<string>) -> result<string,string>`, `add-ribbon-icon(icon, tooltip, command-id)`, `add-status-bar(text, tooltip)`, `show-notice(message, timeout-ms: option<u32>)`, `show-modal(title, body)`.
- **`events`**: `emit(name, payload) -> result<_,string>`, `on(name) -> result<_,string>`.
- **`net`**: `http-request(url, method, body: option<string>, headers: option<map<string,string>>) -> result<http-response,string>`.
- **`storage`**: `get(key) -> option<string>`, `set(key, value)`, `delete(key)`, `keys() -> list<string>`.
- **`search`**: `query(text, limit: option<u32>) -> list<search-result>`.
- **`logging`**: `log-info`, `log-warn`, `log-error`.
- **`types`** records: `extension-spec { kind, json-payload }`, `http-response { status: u16, headers: map<string,string>, body: string }`, `search-result { path: string }`.

---

## Discovery, Dependencies & Failure Isolation

Discovery is per-plugin fallible; one bad plugin never fails the whole boot:

- Invalid manifest JSON, ID/directory mismatch, unknown capability, version rejection, missing `plugin.wasm`, missing/failed dependency, dependency cycle, WASM compile failure, or `init` failure produces `PluginStatus::Failed { reason }` and boot continues with remaining plugins.
- A plugin whose dependency is missing/failed is failed with the propagated reason. Dependency cycles fail only the members of the cycle.
- `list_plugins` reports each plugin's `id`, `name`, `version`, `capabilities`, `status` (`Disabled`, `Loaded`, or `Failed { reason }`), directory path, and registered `commands`, `views`, and `leaves` in dependency order. The settings Community Plugins section lists these and toggles enable/disable through `set_plugin_enabled`, which re-registers or detaches contributions as appropriate and returns the refreshed list.
- No plugins directory/manifests is a valid idle state: the app creates `.basalt/plugins/` and defers host boot; `list_plugins` returns `[]`. The host crate itself treats an unreadable/nonexistent plugins directory as a discovery error.
- **Limit:** installed WASM plugin enable/disable state is host lifecycle state, not the core-plugin `enabledPlugins` vault setting. Core-plugin flags in that setting map to built-in first-party features (`backlinks`, `canvas`, `command-palette`, `dailies`, `graph`, `templates`).

---

## Sandbox, Paths & Resource Limits

- **Vault path confinement:** every plugin-supplied path is vault-relative. Empty paths, absolute paths, root/drive prefixes, paths resolving to the vault root, `..` escapes, and symlink escapes (including dangling leaf symlinks and symlinked parent directories for not-yet-created files) are rejected. The host fails closed when no vault root is configured.
- **No ambient filesystem:** plugins run through the component host imports only; there are no vault-root/world filesystem preopens or inherited environment/arguments. Plugin code cannot read arbitrary host files except through the gated vault/metadata/search ports.
- **Wasmtime engine:** one engine is shared by the host; each plugin has its own store, and compiled components are reused across enable/disable cycles.
  - Epoch interruption default: **on**, tick **100 ms**, deadline **10 ticks** (a fresh deadline is armed before every guest call; runaway guests trap and the plugin becomes `Failed`).
  - Per-plugin linear-memory ceiling default: **64 MiB** (`max_wasm_memory_bytes = 0` disables the host ceiling and falls back to Wasmtime's default).
  - Compilation cache default: enabled, configured under the app cache directory at `wasm_cache/wasmtime.toml` (shared across vaults, not per vault).
- **Concurrency/liveness:** host boot and guest calls run on blocking tasks, never the async reactor; a plugin's store is loaned out while its guest runs so a blocking `prompt`/`http-request` in one plugin does not hold the global host lock and stall other plugins or admin commands. A trapped subscriber is failed/detached and event delivery continues to others.
- **Event bus:** in-memory and live-only, no persistence or replay. Emitted event names must start with `<plugin-id>:`; attempts under another prefix (including core prefixes like `vault:` or `settings:`) return an error. Plugins may subscribe to any valid exact event name; duplicate `on` is a no-op, and subscriptions are dropped on deinit/disable.
- **HTTP port:** blocking `ureq` client over rustls; connect timeout 10 s, global timeout 30 s. Plugin-supplied request headers are currently ignored; response headers are returned.
- **Storage port:** `data.json` is read and rewritten as a whole file on every `get`/`set`/`delete`/`keys` call; it is a JSON object whose values are strings (non-string values are ignored on read; corruption defaults to an empty map).

---

## Authoring Contract

- Rust guest path: depend on `basalt-plugin-sdk` + `wit-bindgen = "0.62"` and standard crates only (the template enforces this cleanroom rule; guests must not import Basalt internals).
- Crate type: `cdylib`; target `wasm32-wasip2`; call `basalt_plugin_sdk::generate_plugin!()` at the crate root and implement `exports::basalt::plugin::plugin::Guest` (`init`, `deinit`, `handle_command`, `handle_event`), then `export!(YourPlugin)`.
- Build and install:

```bash
cargo build --manifest-path path/to/plugin/Cargo.toml --target wasm32-wasip2 --release
scripts/platform/install-plugin.sh <vault> path/to/plugin
```

- First-party examples live under `apps/plugins/examples/` (`clipper`, `views`, `metrics`, `pomodoro`, `leaf-lab`) and the starter under `apps/plugins/template/`.

## Related Reference

- [File Formats Reference](/docs/reference/file-formats#basalt-vault--app-state-files) — `.basalt/plugins/` layout and app/vault state files.
- [Settings Reference](/docs/reference/settings) — core `enabledPlugins` setting vs community plugin lifecycle.
- [Commands Reference](/docs/reference/commands) — first-party commands and command IDs.

