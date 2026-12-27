---
title: "Building Plugins"
description: "A Basalt plugin is a Rust crate compiled to a wasm32-wasip2 component that implements the WIT package basalt:plugin@0.2.0."
section: guides
archetype: guide
order: 21
group: "Customization & Plugins"
---
The host loads it in a wasmtime component-model engine, enforces the capabilities declared in its manifest, and exposes a small set of vault, editor, UI, network, storage, search, event and logging imports.

This page is the authoring reference: contract, template, manifest validation,
host API behavior, UI bridge protocol and build/install steps. For the
end-user view of installing and enabling plugins, see [Plugins](/docs/guides/plugins).

---

## The contract

The canonical contract is `apps/plugins/sdk/wit/plugin.wit`. The guest SDK
embeds that file at macro expansion time through `basalt-plugin-sdk`, and the
host generates bindings from the same file.

```wit
package basalt:plugin@0.2.0;

interface plugin {
    init: func();
    deinit: func();
    handle-command: func(command-id: string);
    handle-event: func(name: string, payload: string);
}

world basalt-plugin {
    import vault;
    import metadata;
    import editor;
    import ui;
    import events;
    import net;
    import storage;
    import search;
    import logging;
    import types;
    export plugin;
}
```

- `init` is called once after instantiation.
- `deinit` is called when the plugin is disabled or the app shuts down.
- `handle-command` receives command ids the plugin registered and the user
  invoked.
- `handle-event` receives events the plugin subscribed to with exact-name
  subscriptions; the payload is an opaque JSON string.

The `types` interface defines three records used by the imports:

```wit
record extension-spec { kind: string, json-payload: string }
record http-response { status: u16, headers: map<string, string>, body: string }
record search-result { path: string }
```

---

## Quick start from the template

Start from `apps/plugins/template/`, which is a standalone Cargo workspace:

```bash
cp -r apps/plugins/template path/to/my-plugin
```

A plugin crate uses `crate-type = ["cdylib"]`, depends on the SDK and
`wit-bindgen`, and stays outside the root workspace. If your crate is not a
sibling of `apps/plugins/sdk`, point the SDK path at that directory.

```toml
[package]
name = "basalt-plugin-myplugin"
version = "0.1.0"
edition = "2021"
publish = false

[lib]
crate-type = ["cdylib"]

[dependencies]
basalt-plugin-sdk = { path = "../sdk" }
wit-bindgen = "0.62"

[workspace]
```

Call `generate_plugin!()` once at the crate root, implement the generated
`Guest` trait, and export your type:

```rust
use basalt_plugin_sdk::generate_plugin;

generate_plugin!();

use exports::basalt::plugin::plugin::Guest;
use basalt::plugin::{events, logging, net, storage, ui, vault};

struct Plugin;

impl Guest for Plugin {
    fn init() {
        logging::log_info("My plugin initialized");
        ui::register_command("myplugin:run", "Run Action");
    }

    fn deinit() {
        logging::log_info("My plugin unloaded");
    }

    fn handle_command(command_id: String) {
        if command_id == "myplugin:run" {
            ui::show_notice("Action executed!", Some(3000));
        }
    }

    fn handle_event(name: String, payload: String) {
        logging::log_info(&format!("Event received: {name} with payload: {payload}"));
    }
}

export!(Plugin);
```

Build the component for `wasm32-wasip2`:

```bash
cargo build --target wasm32-wasip2 --release
```

The artifact is
`target/wasm32-wasip2/release/<package_name_with_underscores>.wasm`; dashes in
the package name become underscores (`basalt-plugin-myplugin` becomes
`basalt_plugin_myplugin.wasm`). The SDK re-exports `wit_bindgen`, but keep
`wit-bindgen = "0.62"` as a direct dependency because generated bindings
reference `wit_bindgen::` paths.

### Cleanroom rule

Guest crates may depend only on:

1. `basalt-plugin-sdk`;
2. `wit-bindgen` (currently `0.62`);
3. the Rust standard library and ordinary third-party crates such as `serde`
   and `serde_json`.

Do not depend on Basalt internal crates. Guest crates are standalone
workspaces; the root `bun run lint:rust` gate covers `apps/plugins/host` and
`apps/plugins/sdk` only. Lint each guest crate with its own manifest:

```bash
cargo clippy --manifest-path path/to/my-plugin/Cargo.toml -- -D warnings
```

---

## Manifest reference

Every plugin directory needs a `manifest.json`:

```json
{
  "id": "com.example.myplugin",
  "name": "My Plugin",
  "version": "0.1.0",
  "minBasaltVersion": "0.1.0",
  "apiVersion": "0.2.0",
  "description": "What this plugin does",
  "author": "Your Name",
  "homepage": "https://example.com",
  "capabilities": ["ui:register", "vault:read", "storage:kv"],
  "dependencies": []
}
```

| Field | Required | Rules |
| :--- | :--- | :--- |
| `id` | Yes | Discovery handle. Must exactly equal the directory name under `.basalt/plugins/`. |
| `name` | Yes | Display name in Settings and UI badges. |
| `version` | Yes | Version string shown as `v{version}` in Settings. |
| `minBasaltVersion` | Yes | Minimum Basalt version. When non-empty it is parsed as semver (surrounding whitespace and a leading `v` are tolerated) and must not exceed the running app version (currently `0.2.0`). |
| `apiVersion` | Yes in practice | WIT world version. Missing or empty values default to legacy `0.1.0`; the host currently requires major/minor `0.2.0` and rejects old manifests with a migration hint. |
| `description` | Yes | Short description string. |
| `author` | No | Optional author string. |
| `homepage` | No | Optional URL string. |
| `capabilities` | No | Array of capability names; defaults to empty. Unknown names fail discovery. |
| `dependencies` | No | Array of plugin ids; defaults to empty. Dependencies must load first. |

Validation is fail-closed per plugin:

- A directory is considered only if it contains `manifest.json`; the directory
  name must match `id`.
- `apiVersion` must parse as semver and match the host's major and minor
  version (`0.2.0`).
- Every capability must be one of the eight known names below.
- The directory must contain `plugin.wasm`; missing components fail the plugin.
- A missing or failed dependency fails that plugin. A dependency cycle fails
  the plugins in the cycle. Dependencies are loaded before dependents and
  unloaded after them.
- A bad plugin, bad manifest or failed `init` records a failure reason and
  boot continues with the remaining plugins. Only an unreadable plugins
  directory is a hard boot error.

---

## Capabilities and denial behavior

| Capability | Gates |
| :--- | :--- |
| `vault:read` | `vault::read-note`, `vault::list-notes`, `vault::path-exists` |
| `vault:write` | `vault::write-note`, `vault::create-note`, `vault::delete-note`, `vault::rename-note` |
| `metadata:read` | All `metadata` calls: frontmatter, tags, backlinks, outgoing links |
| `editor:cm6` | `editor::register-extension` |
| `ui:register` | `ui::register-view`, `register-leaf`, `register-command`, `register-command-with-icon`, `open-leaf`, `prompt`, `add-ribbon-icon`, `add-status-bar` |
| `net:http` | `net::http-request` |
| `storage:kv` | `storage::get`, `set`, `delete`, `keys` |
| `search:query` | `search::query` |

`events` and `logging` are not capability-gated. `ui::execute-command`,
`show-notice` and `show-modal` pass through to the app registry/UI without a
`ui:register` check.

Fallible calls (`result<T, string>`) return an error when the capability is
missing. Infallible calls log a warning and degrade: list/exists calls return
empty or `false`, metadata lists return empty, storage returns nothing or
no-ops, search returns no results, and UI registrations are ignored.
`open-leaf` and `prompt` return an error without `ui:register`, and
`open-leaf` only opens a leaf type that the calling plugin registered itself.

---

## Host API reference

### `vault`

```wit
read-note: func(path: string) -> result<string, string>;
list-notes: func(dir: option<string>) -> list<string>;
path-exists: func(path: string) -> bool;
write-note: func(path: string, content: string) -> result<_, string>;
create-note: func(path: string, content: string) -> result<_, string>;
delete-note: func(path: string) -> result<_, string>;
rename-note: func(from-path: string, to-path: string) -> result<_, string>;
```

- `read-note` reads a note's raw Markdown and errors if the path is missing or
  not a note. `list-notes` recursively lists notes under `dir`, or the whole
  vault when `dir` is none. `path-exists` checks a vault-relative path.
- `write-note`, `create-note`, `delete-note` and `rename-note` go through the
  canonical vault write lane, so caches, search indexing and recovery observe
  changes. `create-note` creates missing parent directories.
- Every path is vault-relative and resolved against the vault root. Absolute
  paths, drive prefixes, `..` traversal, empty/root targets and symlink
  escapes are rejected.

### `metadata`

```wit
frontmatter: func(path: string) -> result<map<string, string>, string>;
all-tags: func() -> list<string>;
backlinks: func(path: string) -> list<string>;
outgoing-links: func(path: string) -> list<string>;
```

- `frontmatter` returns the note's frontmatter fields as string key/value
  pairs, or an error if the note cannot be read/indexed.
- `all-tags`, `backlinks` and `outgoing-links` return vault metadata lists;
  links are vault-relative note paths.

### `editor`

```wit
register-extension: func(spec: extension-spec);
```

`spec.kind` selects one of two declarative extensions; `spec.json-payload` is
a JSON object string. Unsupported kinds, invalid JSON and failed validation
log a warning and are dropped.

**Keymap** (`kind: "keymap"`):

```json
{
  "bindings": [
    { "key": "Mod-Enter", "command": "myplugin:run" }
  ]
}
```

Each binding is a CodeMirror key string and a command id. When the key fires,
the host dispatches the binding's command to the plugin's command handling and
prevents the default key behavior.

**Block widget** (`kind: "block-widget"`):

```json
{
  "tag": "x-my-widget",
  "className": "my-widget",
  "template": "<div class=\"my-widget\">{{body}}</div>"
}
```

`tag` is the fence info token (for backtick fences) the widget claims. Tags
already owned by a built-in block language are reserved and rejected.
`className` is an optional scoping class on the widget container. `template`
is an optional sanitized wrapper whose `{{body}}` placeholder is replaced by
the escaped fence body. Empty tags, non-string fields and reserved tags are
rejected.

### `ui`

```wit
register-view: func(view-id: string, title: string, icon: string);
register-leaf: func(leaf-type: string, name: string, extensions: list<string>, icon: string);
register-command: func(command-id: string, title: string);
register-command-with-icon: func(command-id: string, title: string, icon: string);
execute-command: func(command-id: string);
open-leaf: func(leaf-type: string) -> result<_, string>;
prompt: func(title: string, placeholder: option<string>) -> result<string, string>;
add-ribbon-icon: func(icon: string, tooltip: string, command-id: string);
add-status-bar: func(text: string, tooltip: string);
show-notice: func(message: string, timeout-ms: option<u32>);
show-modal: func(title: string, body: string);
```

- `register-command` adds a palette command. `register-command-with-icon`
  accepts a Tabler icon name; unknown names fall back to text-only.
  `execute-command` invokes a command id; plugin-owned command ids are routed
  to the owning plugin's `handle-command`.
- `add-ribbon-icon` adds a ribbon button bound to a command id;
  `add-status-bar` adds status text and tooltip; `show-notice` shows a toast
  with an optional timeout (default 3000 ms); `show-modal` shows a simple
  title/body dialog with an Ok button.
- `prompt` shows a modal with a single-line input and optional placeholder. It
  blocks the guest call until the user answers, returning the string; cancel
  or a 120-second timeout returns an error.
- `register-view` adds a dock view. `register-leaf` adds a custom main-pane
  leaf type with display name, accepted extensions and icon; `open-leaf` opens
  one of the calling plugin's own leaf types.

#### Dock views

The native dock view host listens on the plugin's `${pluginId}:view:${viewId}`
and `${pluginId}:state` channels. Emit an event on one of those channels with
a string, a list of strings or a JSON payload to update the view. It renders
the payload natively; before the first update it shows a "Ready for plugin
updates" empty state with the channel label. The header shows the view title
and plugin badge.

#### Custom leaves

A custom leaf can render either natively or with a bundled HTML UI.

- **Native fallback:** when the plugin directory has no `ui/index.html`, the
  leaf renders a header with the title and leaf/plugin badges plus a body that
  displays string, string-list or JSON payloads. It listens on
  `${pluginId}:leaf:${leafType}`, `${pluginId}:state` and
  `${pluginId}:leaf:${tabId}`. Before updates it shows an empty
  "Dynamic Leaf Container" state with target and channel labels.
- **Bundled iframe UI:** when `<pluginDir>/ui/index.html` exists, the leaf
  mounts it in an iframe with `sandbox="allow-scripts"` on a local asset URL
  (`convertFileSrc`). The frame has an opaque origin and no same-origin access
  to Basalt. It stays mounted across show/hide and pane moves and receives
  focus on load.

The iframe bridge uses `postMessage`:

Host to iframe:

| Message | Meaning |
| :--- | :--- |
| `basalt:event` | Object with `kind`, `name` and `payload`. Relays events on `${pluginId}:leaf:${leafType}`, `${pluginId}:state` and `${pluginId}:leaf:${tabId}`. |
| `basalt:theme` | Object with `kind` and `theme`. `theme` maps live `--sat-*` token names to computed values. Sent on ready and again whenever `data-theme` on the document element changes. |

Iframe to host:

| Message | Meaning |
| :--- | :--- |
| `basalt:ready` | Signals the UI is loaded. The host replies with `basalt:theme` and emits `${pluginId}:ui:request` so the plugin can push initial state. |
| `basalt:emit` | Object with `kind`, `name` and `payload`. Emits a plugin event with that name and payload. |
| `basalt:toggle-fullscreen` | Collapses or expands both workspace side splits and toggles document fullscreen. |
| `basalt:keydown` | Object with `kind` and `event` (`key`, `code`, modifier flags and `repeat`). The host re-dispatches a `keydown` event on the window. |

The host does not inject a CSP into bundled plugin UI documents. Remote
requests from plugin UI are forbidden by contract, not blocked at runtime; ship
a self-contained bundle, for example a Vite build with inlined assets in
`ui/dist/index.html`, and talk only through the `postMessage` bridge. Browser
storage APIs in an opaque-origin frame are not a durable substitute for
`storage:kv`.

### `events`

```wit
emit: func(name: string, payload: string) -> result<_, string>;
on: func(name: string) -> result<_, string>;
```

- `on` subscribes to an exact event name. Subscribing to the same name twice is
  a no-op; invalid event names return an error. Subscriptions are held in the
  plugin's lifecycle record and dropped on `deinit` or disable.
- Core event prefixes `vault:`, `workspace:`, `tabs:` and `settings:` are
  subscribe-only for plugins. `vault:modify` is delivered.
- `emit` requires a name under the plugin's own id prefix; another prefix
  returns an error. Payloads are opaque JSON strings.
- Events are in-memory and live-only: no persistence, replay or delivery after
  deinit.
- The renderer emits `tick:second` once per second while any plugin is loaded.

### `net`

```wit
http-request: func(url: string, method: string, body: option<string>,
                   headers: option<map<string, string>>)
                   -> result<http-response, string>;
```

Requests run through the host's HTTPS client (ureq with rustls) and return
status, headers and body. The connect timeout is 10 seconds and the overall
timeout is 30 seconds. Request `headers` are currently ignored by the host even
though the parameter exists. The call blocks only the calling plugin's store.

### `storage`

```wit
get: func(key: string) -> option<string>;
set: func(key: string, value: string);
delete: func(key: string);
keys: func() -> list<string>;
```

Storage is a per-plugin string key/value map persisted as JSON in
`<pluginDir>/data.json`. It is namespaced by plugin id; plugins cannot read
each other's keys.

### `search`

```wit
query: func(text: string, limit: option<u32>) -> list<search-result>;
```

Runs a synchronous vault search and returns matching paths (each record has a
`path` field), capped by `limit` when supplied. Without `search:query`, the
call logs a warning and returns an empty list.

### `logging`

`log-info`, `log-warn` and `log-error` write to the host log, which appears in
the terminal with a `[plugin]` prefix. They are always available.

---

## Runtime boundaries

- **Engine:** one shared wasmtime component-model engine with a component-model
  map and an optional on-disk compilation cache under the app cache directory
  (`wasm_cache/wasmtime.toml`).
- **Time budget:** epoch interruption is armed before every guest call. The
  default is a 100 ms epoch tick with a 10-tick deadline, about one second of
  guest execution per call. Interrupted or trapped calls fail that plugin.
- **Memory:** each store has a wasm memory limit of 64 MiB by default. A host
  configuration value of `0` disables the cap.
- **WASI:** no preopened directories, environment variables or arguments are
  exposed; only stdout inheritance is configurable. Guests reach vault files
  only through `vault` APIs.
- **Isolation:** plugin state is per store. Blocking host calls (`net` and
  `prompt`) occupy only that plugin's store; other plugins keep running. A
  trap, panic, failed `init` or failed dependency marks just the affected
  plugin failed and boot continues.
- **No clock import:** the WIT `0.2.0` world has no clock function; use WASI
  clock support if the guest needs time.
- **No reflection or dynamic capabilities:** granted capabilities are fixed at
  discovery from the manifest.
- **No JavaScript plugin compatibility:** Obsidian-style JavaScript plugins are
  not supported.

---

## Packaging, installing and testing

The installer script reads the manifest id, builds the plugin and copies it
into the vault:

```bash
scripts/platform/install-plugin.sh <vault> path/to/my-plugin
```

Flags:

- `--force` — overwrite an existing install and rebuild `ui/` when the crate
  has `ui/package.json`.
- `--no-build` — skip the Cargo build (and UI bundling) and copy the existing
  artifacts.

The resulting layout is:

```text
<vault>/.basalt/plugins/<plugin-id>/
  manifest.json
  plugin.wasm
  ui/                 # copied from ui/dist/ or a single ui/index.html
  data.json           # created at runtime by storage:kv
```

The directory name is always the manifest `id`, never the crate directory
name. After install or replacement, restart Basalt: discovery runs at boot
only. Toggling a plugin in **Settings → Community plugins** does not install
or delete files.

Useful checks while developing:

```bash
cargo clippy --manifest-path path/to/my-plugin/Cargo.toml -- -D warnings
cargo build --manifest-path path/to/my-plugin/Cargo.toml --target wasm32-wasip2 --release
scripts/platform/install-plugin.sh <vault> path/to/my-plugin
```

---

## Repository examples

All examples are standalone guest workspaces under `apps/plugins/examples/`.
They are not preinstalled and serve as copyable references:

| Example | Capabilities | What to study |
| :--- | :--- | :--- |
| `clipper` (`basalt.clipper`) | `ui:register`, `vault:read`, `vault:write`, `storage:kv`, `net:http` | Commands that read a URL from `Clips/_url.txt`, fetch YouTube oEmbed or web content, and create clipped notes with frontmatter. |
| `views` (`basalt.views`) | `ui:register`, `storage:kv`, `vault:read` | A dock view (`basalt.views.dock`) updated through events, plus storage and view commands. |
| `metrics` (`basalt.metrics`) | `ui:register`, `vault:read` | A read-only observer of `vault:modify` and `tick:second`, status-bar word count and reading time at 200 WPM, a milestone event every 500 words, and a deliberate denied-write probe. |
| `pomodoro` (`basalt.pomodoro`) | `ui:register`, `storage:kv` | Commands and status updates backed by a React/Vite `ui/` bundle built to an inlined `ui/dist/index.html`, plus a custom leaf. |
| `leaf-lab` (`basalt.leaflab`) | `ui:register`, `vault:read`, `storage:kv` | A custom leaf (`basalt.leaflab.dashboard`) receiving JSON snapshots over `${pluginId}:leaf:${leafType}` and `tick:second`. |

## Related

- [Plugins](/docs/guides/plugins) — installing, capabilities, sandbox and example guests
- [Plugin manifest reference](/docs/reference/plugin-manifest) — manifest fields, WIT contract and limits
- [File formats reference](/docs/reference/file-formats#basalt-vault--app-state-files) — `.basalt/plugins/` layout
- [Commands reference](/docs/reference/commands) — command IDs and palette integration

