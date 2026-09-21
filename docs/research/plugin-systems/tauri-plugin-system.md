# Tauri Plugin System — Deep Research

**Date**: 2026-09-16  
**Purpose**: Investigate Tauri's native plugin architecture, its suitability as a foundation for app-level user-facing extensibility, and gaps relative to Obsidian-style plugin systems.

---

## Table of Contents

1. [Tauri Plugin Architecture](#1-tauri-plugin-architecture)
2. [Plugin Lifecycle](#2-plugin-lifecycle)
3. [Plugin Capabilities](#3-plugin-capabilities)
4. [Tauri v2 Plugin Changes](#4-tauri-v2-plugin-changes)
5. [Community Plugins](#5-community-plugins)
6. [Using Tauri Plugins for User-Facing Extensibility](#6-using-tauri-plugins-for-user-facing-extensibility)
7. [Rust ↔ JavaScript Bridge](#7-rust--javascript-bridge)
8. [Tauri + WASM](#8-tauri--wasm)
9. [Limitations for User-Facing Extensibility](#9-limitations-for-user-facing-extensibility)
10. [Comparison](#10-comparison)

---

## 1. Tauri Plugin Architecture

A Tauri plugin is a **compile-time Rust crate** plus an **optional NPM package** for JavaScript API bindings. For mobile, it also includes a Kotlin/Android library and a Swift/iOS package.

**Sources**: [Plugin Development docs](https://v2.tauri.app/develop/plugins/), [Plugin trait (docs.rs)](https://docs.rs/tauri/latest/tauri/plugin/trait.Plugin.html)

### Structure

```
tauri-plugin-{name}/
├── src/                   # Rust code (commands, lifecycle, state)
│   ├── lib.rs             # Plugin entry point
│   ├── commands.rs        # IPC command definitions
│   ├── error.rs           # Error types
│   ├── desktop.rs         # Desktop implementation
│   └── mobile.rs          # Mobile implementation
├── permissions/           # ACL permission definitions (TOML/JSON)
│   ├── default.toml
│   └── commands/
├── guest-js/              # TypeScript API bindings source
├── dist-js/               # Built JS bindings
├── android/               # Kotlin library (Android)
├── ios/                   # Swift package (iOS)
├── Cargo.toml             # Rust crate metadata
└── package.json           # NPM package metadata
```

**Naming**: `tauri-plugin-{name}` (Rust crate), `@scope/plugin-{name}` or `tauri-plugin-{name}-api` (NPM). Identifiers must be lowercase ASCII + hyphens; a single colon `:` is permitted only as `<plugin>:<permission>`.

### The Plugin Trait

The core abstraction is the `Plugin<R: Runtime>` trait:

```rust
// docs.rs/tauri/latest/tauri/plugin/trait.Plugin.html

trait Plugin<R: Runtime> {
    fn name(&self) -> &'static str;

    // Optional hooks (all have defaults):
    fn initialize(&mut self, app: &AppHandle<R>, config: JsonValue) -> Result<(), Box<dyn Error>>;
    fn initialization_script(&self) -> Option<String>;
    fn on_navigation(&mut self, webview: &Webview<R>, url: &Url) -> bool;
    fn on_page_load(&mut self, webview: &Webview<R>, payload: &PageLoadPayload<'_>);
    fn webview_created(&mut self, webview: Webview<R>);
    fn window_created(&mut self, window: Window<R>);
    fn on_event(&mut self, app: &AppHandle<R>, event: &RunEvent);
    fn extend_api(&mut self, invoke: Invoke<R>) -> bool;
}
```

**Plugin Builder**: Most plugins use `tauri::plugin::Builder` rather than implementing the trait directly:

```rust
use tauri::plugin::{Builder, TauriPlugin, Runtime};

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("my-plugin")
        .setup(|app, api| {
            // Initialize state, spawn threads, etc.
            app.manage(MyState::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![my_command])
        .on_navigation(|window, url| { true })
        .on_webview_ready(|window| { /* per-window init */ })
        .on_event(|app, event| { /* event loop events */ })
        .on_drop(|app| { /* cleanup */ })
        .build()
}
```

### How Plugins Are Registered

Plugins are registered at **compile time** via the `tauri::Builder`:

```rust
tauri::Builder::default()
    .plugin(tauri_plugin_fs::init())       // official fs plugin
    .plugin(tauri_plugin_http::init())     // official http plugin
    .plugin(my_custom_plugin::init())       // your plugin
    .run(tauri::generate_context!())
```

**There is no runtime plugin registration API.** This is the fundamental constraint for user-facing extensibility. See [#8090](https://github.com/tauri-apps/tauri/issues/8090) and [#4525](https://github.com/tauri-apps/tauri/issues/4525) on GitHub for maintainer confirmation.

---

## 2. Plugin Lifecycle

**Source**: [Plugin Development docs — Lifecycle Events](https://v2.tauri.app/develop/plugins/#lifecycle-events)

Tauri plugins hook into five lifecycle events:

### Registration Order

Plugins initialize in the order they are registered with `.plugin()`. The `setup` hook runs once during `App::setup`, receiving the `AppHandle` and a `PluginApi` (which provides access to the plugin's typed config).

### Lifecycle Hooks

| Hook               | When                           | Purpose                                               |
| ------------------ | ------------------------------ | ----------------------------------------------------- |
| `setup`            | Plugin initialization          | Register state, spawn background tasks, access config |
| `on_navigation`    | Webview navigates to a URL     | Validate/block navigation (return `false` to cancel)  |
| `on_webview_ready` | New webview/window created     | Per-window initialization, event listeners            |
| `on_event`         | Event loop events (`RunEvent`) | Handle `ExitRequested`, `Exit`, window events, etc.   |
| `on_drop`          | Plugin deconstructed           | Cleanup resources, flush state to disk                |

### State Management

Plugins manage state the same way as application code:

```rust
struct PluginState(Mutex<HashMap<String, String>>);

Builder::new("my-plugin")
    .setup(|app, _api| {
        app.manage(PluginState(Default::default()));
        // Spawn background tasks:
        std::thread::spawn(move || { /* ... */ });
        Ok(())
    })
```

State is retrievable via `AppHandle::state::<T>()` and in commands via `tauri::State<'_, T>`.

### Configuration

Plugin configuration lives in `tauri.conf.json` under `plugins.{plugin-name}` and is parsed into a typed struct:

```rust
#[derive(Deserialize)]
pub struct Config { timeout: usize }

Builder::<R, Config>::new("my-plugin")
    .setup(|app, api| {
        let timeout = api.config().timeout;
        Ok(())
    })
```

---

## 3. Plugin Capabilities

**Source**: [Features & Recipes](https://v2.tauri.app/plugin/), [plugins-workspace README](https://github.com/tauri-apps/plugins-workspace/blob/v2/README.md)

### What Tauri Plugins Can Do

Tauri plugins can hook into virtually every system capability. The official plugins workspace provides ~29 plugins:

| Category        | Plugins                                                                                          | Example                                                 |
| --------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| **File System** | `fs`                                                                                             | Scoped file read/write with ACL permissions             |
| **Networking**  | `http`, `websocket`, `localhost`                                                                 | HTTP client, WebSocket, localhost dev server            |
| **System**      | `shell`, `process`, `autostart`, `single-instance`                                               | Spawn processes, system startup, single instance        |
| **Storage**     | `store`, `sql`, `stronghold`                                                                     | Key-value store, SQLite, encrypted DB                   |
| **UI**          | `dialog`, `notification`, `opener`, `positioner`, `window-state`                                 | Native dialogs, notifications, window positioning       |
| **Platform**    | `clipboard`, `global-shortcut`, `deep-link`, `updater`                                           | Clipboard, hotkeys, URL scheme handling, OTA updates    |
| **Mobile**      | `barcode-scanner`, `biometric`, `geolocation`, `haptics`, `nfc`                                  | Camera scanning, fingerprint auth, GPS, haptic feedback |
| **Core**        | `core:path`, `core:event`, `core:window`, `core:app`, `core:resources`, `core:menu`, `core:tray` | Path resolution, events, windows, menus, tray           |

### Plugin-Specific Capabilities (Examples)

A plugin can:

- **Expose IPC commands**: `#[command]` functions callable from JS via `invoke('plugin:<name>|<cmd>')`
- **Emit/listen events**: Global and webview-scoped events via `Emitter`/`Listener` traits
- **Inject JS initialization scripts**: `initialization_script()` runs after global object creation
- **Manage app state**: Via `app.manage()` and `tauri::State` injection
- **Hook lifecycle events**: Navigation, webview creation, app exit, etc.
- **Define scoped permissions**: Restrict file paths, allowed binaries, etc.
- **Add menus and tray items**: Via the `core:menu` and `core:tray` plugins
- **Handle mobile-specific code**: Swift (`Plugin` subclass) and Kotlin (`@Command` annotations)

### Autogenerated Permissions

Plugins use `build.rs` to auto-generate `allow-{cmd}` and `deny-{cmd}` permissions:

```rust
// build.rs
const COMMANDS: &[&str] = &["upload", "download"];
fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
```

This generates `allow-upload`, `deny-upload`, `allow-download`, `deny-download` permissions. Plugins also ship `default.toml`, `read-files.toml`, `scope-home.toml` etc. for fine-grained access control.

---

## 4. Tauri v2 Plugin Changes

**Sources**: [Tauri 2.0 release blog](https://v2.tauri.app/blog/tauri-2.0.mdx), [Plugin Development docs](https://v2.tauri.app/develop/plugins/), [Permissions docs](https://v2.tauri.app/security/permissions/), [Capabilities docs](https://v2.tauri.app/security/capabilities/)

### Major Changes from v1 to v2

| Aspect                | Tauri v1                                    | Tauri v2                                                                 |
| --------------------- | ------------------------------------------- | ------------------------------------------------------------------------ |
| **Access Control**    | Static `allowlist` in `tauri.conf.json`     | Dynamic **permissions** + **scopes** + **capabilities**                  |
| **Mobile Support**    | None                                        | Swift (iOS) + Kotlin (Android) plugins                                   |
| **Permission Model**  | Binary allow/deny per API surface           | Fine-grained per-command ACL with scope enforcement                      |
| **Capability Files**  | None                                        | `src-tauri/capabilities/*.json` — attach permissions to windows/webviews |
| **Scoped Access**     | None                                        | `CommandScope<T>` / `GlobalScope<T>` for parameter-level restrictions    |
| **App Commands**      | Registered in `invoke_handler`, all allowed | App commands also respect ACL via `AppManifest::commands` in `build.rs`  |
| **Binary Payloads**   | Not supported                               | `tauri::ipc::Response` / `InvokeBody::Raw` for zero-copy binary transfer |
| **Streaming**         | Limited                                     | `tauri::ipc::Channel<T>` for efficient data streaming                    |
| **IPC Protocol**      | `postMessage`-only                          | `ipc://localhost` custom protocol (primary) + `postMessage` fallback     |
| **Invoke Protection** | None                                        | `Tauri-Invoke-Key` header prevents unauthorized frame invocation         |
| **Isolation Pattern** | Basic                                       | Full isolation mode (brownfield/isolation CSP patterns)                  |

### The New ACL System (Permissions, Scopes, Capabilities)

**Tauri 2.0 release blog** ([source](https://v2.tauri.app/blog/tauri-2.0.mdx), lines 195-208):

> "The new system we implemented is using `permissions` — 'On-off toggles for Tauri commands', `scopes` — 'Parameter validation for Tauri commands', and `capabilities` — 'Attaching permissions and scopes to Windows and WebViews', to create a flexible but simple to use access control system."

The three-layer ACL:

1. **Permissions** — Named allow/deny toggles for specific commands (`allow-read-file`, `deny-read-file`)
2. **Scopes** — Parameterized restrictions (e.g., only paths under `$HOME/*`)
3. **Capabilities** — Attach permissions + scopes to specific windows/webviews, with platform filtering

Example capability file (`src-tauri/capabilities/main.json`):

```json
{
  "identifier": "main-capability",
  "windows": ["main"],
  "platforms": ["linux", "macOS", "windows"],
  "permissions": [
    "core:default",
    "fs:read-files",
    "fs:scope-home",
    "http:allow-request"
  ]
}
```

Capabilities can be **platform-specific** (desktop vs mobile) and can target **remote URLs** (allow `https://*.tauri.app` to access certain commands).

### Mobile Plugin Development

v2 plugins can include:

- **Android**: Kotlin library with `@Command` annotations
- **iOS**: Swift package with `Plugin` subclass
- **Rust mobile code**: Platform-specific Rust via `#[cfg(mobile)]`

The plugin lifecycle on mobile adds `on_android_activity_resumed`, `on_android_back_button`, etc.

---

## 5. Community Plugins

**Sources**: [plugins-workspace README](https://github.com/tauri-apps/plugins-workspace/blob/v2/README.md), [Awesome Tauri](https://github.com/tauri-apps/awesome-tauri), [GitHub API search](https://api.github.com/search/repositories?q=tauri+extension+host+plugin&per_page=10)

### Official Plugins (29 in plugins-workspace)

The official `tauri-apps/plugins-workspace` repository maintains all official plugins. These are the most commonly used. Each follows the pattern of:

- A Rust crate under `plugins/{name}/`
- An NPM package under `packages/api-plugin-{name}/`
- Permission files under `permissions/`

### Notable Community Projects

| Project                                                                                         | Stars | Description                                                                  |
| ----------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------- |
| **Kunkun** ([kunkun.sh](https://kunkun.sh/))                                                    | —     | Raycast-like launcher using Tauri + iframe/web-worker/Deno for JS extensions |
| **Orbis** ([cyberpath-HQ/orbis](https://github.com/cyberpath-HQ/orbis))                         | 9★    | WASM-sandboxed plugins on Tauri backend, schema-driven UI                    |
| **Omni** ([Omni-App-AI/Omni](https://github.com/Omni-App-AI/Omni))                              | 5★    | AI agent with 25+ integrations + sandboxed WASM plugins                      |
| **QuickPeach** ([quickpeach-plugin-host](https://github.com/Quickpeach/quickpeach-plugin-host)) | 0★    | Typed plugin host crate: manifest, permissions, storage, lifecycle hooks     |
| **tauri-wasm** ([p1mo/tauri-wasm](https://github.com/p1mo/tauri-wasm))                          | 22★   | WASM bindings for Tauri v2 API & plugins                                     |
| **Aurora Terminal**                                                                             | 1★    | Tauri terminal with WASM/Lua plugin system                                   |

### Common Plugin Pattern

Community plugins follow the same official pattern:

```rust
// src/lib.rs
use tauri::plugin::{Builder, TauriPlugin, Runtime};

#[tauri::command]
async fn do_something(app: tauri::AppHandle) -> Result<String, String> {
    Ok("done".into())
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("my-plugin")
        .invoke_handler(tauri::generate_handler![do_something])
        .build()
}
```

```rust
// build.rs
const COMMANDS: &[&str] = &["do_something"];
fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
```

```toml
# permissions/default.toml
[default]
description = "Default permissions"
permissions = ["allow-do-something"]
```

---

## 6. Using Tauri Plugins for User-Facing Extensibility

### Can End-Users Install Plugins?

**No, not with Tauri's native plugin system.** This is a compile-time composition model.

**Source**: [GitHub Issue #8090 — "How to Dynamically Load Plugins"](https://github.com/tauri-apps/tauri/issues/8090)

Maintainer response (amrbashir):

> "Plugins in tauri is loaded at compile-time, what you want is not simple as that and is out of tauri's scope. If you need your plugins to be written in JavaScript only, you can just create a script element and use `convertFileSrc` to set the script src to your plugin path, this will use the built-in `asset` protocol."

**Source**: [GitHub Issue #4525 — "Load plugin from dynamic link libraries"](https://github.com/tauri-apps/tauri/issues/4525)

Maintainer response:

> "Use `libloading` crate to dynamically load libraries."

This was a suggestion, not an endorsement — dynamic loading via `libloading` is unsafe and unsupported by Tauri itself.

### What IS Possible (Partial Approaches)

1. **Frontend-only JS plugins** via `<script>` + `convertFileSrc` (asset protocol):
   - Load JS files from a plugin directory at runtime
   - No Rust commands, no native functionality
   - Limited to what JS can do in the webview

2. **Deno/iframe-based extensions** (Kunkun approach):
   - Extensions run in sandboxed iframes or web workers
   - Communicate with host via `postMessage`
   - Host app provides typed API surface
   - Extensions are JS/TS only, sandboxed by default

3. **WASM-sandboxed plugins** (Orbis/Omni approach):
   - Load WASM modules at runtime via wasmtime/wasmer
   - Sandbox via WASM's inherent isolation (no filesystem/network unless explicitly granted)
   - Host provides typed API bridge
   - Requires custom plugin host crate

4. **Dynamic library loading** (theoretical, not recommended):
   - Use `libloading` to load `.so`/`.dll`/`.dylib`
   - Rust has no stable ABI — requires exact compiler version match
   - No permission/sandbox system
   - Unsafe, unversioned, fragile

### Developer-Time Composition (What Tauri Plugins ARE For)

Tauri plugins are designed for **developer-time composition**: the app developer chooses which plugins to include at compile time. This is similar to:

- CMake/webpack plugins (build-time tooling)
- Electron modules (npm dependencies bundled at build)
- Cargo features (conditional compilation)

---

## 7. Rust ↔ JavaScript Bridge

**Sources**: [Calling Rust from Frontend](https://v2.tauri.app/develop/calling-rust/), [Calling Frontend from Rust](https://v2.tauri.app/develop/calling-frontend/), [`ipc-protocol.js`](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri/scripts/ipc-protocol.js), [`protocol.rs`](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri/src/ipc/protocol.rs)

### IPC Flow

The complete message flow from JS `invoke()` to Rust command:

```
1. JS: window.__TAURI_INTERNALS__.invoke('my_command', { arg: 'value' })
      ↓
2. ipc-protocol.js: sendIpcMessage({ cmd, callback, error, payload, options })
      ↓
3. [Primary] fetch('ipc://localhost/my_command', { method: 'POST', body, headers })
      - Headers: Tauri-Callback, Tauri-Error, Tauri-Invoke-Key, Content-Type
      ↓
4. protocol.rs: handle_ipc_message(request, manager, webview_label)
      - Parses IPC message from request body
      - ACL check: permissions + scope validation
      - Dispatches to registered command handler
      - Returns response via Tauri-Response header (ok/error) + JSON/text/bytes body
      ↓
5. [Fallback] window.ipc.postMessage(data) — wry's native IPC handler
      - Used on Android (no custom protocol body support)
      - Used if custom protocol fails (CSP errors)
```

**Source**: `ipc-protocol.js` (line ~29-77):

```javascript
// Primary: custom protocol (Linux/macOS/Windows)
fetch(window.__TAURI_INTERNALS__.convertFileSrc(cmd, "ipc"), {
  method: "POST",
  body: data,
  headers, // Tauri-Callback, Tauri-Error, Tauri-Invoke-Key
}).then((response) => {
  // Tauri-Response header: 'ok' | 'error'
  // Content-Type: application/json | text/plain | (binary)
  const callbackId =
    response.headers.get("Tauri-Response") === "ok" ? callback : error;
  // parse response body → runCallback(callbackId, data)
});

// Fallback: postMessage (Android / CSP failures)
window.ipc.postMessage(data);
```

**Source**: `protocol.rs` (lines 24-43):

```rust
// Headers:
const TAURI_CALLBACK_HEADER_NAME: &str = "Tauri-Callback";
const TAURI_ERROR_HEADER_NAME: &str = "Tauri-Error";
const TAURI_INVOKE_KEY_HEADER_NAME: &str = "Tauri-Invoke-Key";
const TAURI_RESPONSE_HEADER_NAME: &str = "Tauri-Response";

// CORS headers set:
response.headers_mut().insert(
    ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*")
);
```

### Serialization

- **Default**: JSON via `serde::Serialize` / `serde::Deserialize` (arguments and return values)
- **Binary**: `tauri::ipc::Response::new(bytes)` for raw byte payloads (no JSON overhead)
- **Raw request**: `tauri::ipc::Request` with `InvokeBody::Raw` for direct binary input
- **Events**: Always JSON strings (not suitable for large payloads)
- **Channels**: `tauri::ipc::Channel<T>` for efficient streaming with typed callbacks

### Plugin Command Naming

From JS, plugin commands are invoked as:

```typescript
import { invoke } from "@tauri-apps/api/core";
await invoke("plugin:my-plugin|my_command", { arg: "value" });
```

The `plugin:{name}|{cmd}` format routes to the correct plugin's `invoke_handler`.

### Event System

Bidirectional event system between Rust and JS:

```rust
// Rust → JS
app.emit("download-progress", DownloadProgress { percent: 50 }).unwrap();
app.emit_to("main", "file-changed", path).unwrap();

// JS → Rust
import { emit } from '@tauri-apps/api/event';
emit('user-action', { action: 'click' });
```

Events are untyped JSON payloads. For typed communication, use commands instead.

---

## 8. Tauri + WASM

### Frontend WASM (Officially Supported)

**Source**: [Calling Rust from Frontend — WASM section](https://v2.tauri.app/develop/calling-rust/#wasm)

Tauri officially supports Rust→WASM frontends. When using `wasm-bindgen` for a Rust frontend:

```rust
#[wasm_bindgen]
extern "C" {
    // invoke without arguments
    #[wasm_bindgen(js_namespace = ["window", "__TAURI__", "core"], js_name = invoke)]
    async fn invoke_without_args(cmd: &str) -> JsValue;

    // invoke with arguments
    #[wasm_bindgen(js_namespace = ["window", "__TAURI__", "core"])]
    async fn invoke(cmd: &str, args: JsValue) -> JsValue;
}
```

### Backend WASM Hosting (Community Only)

Tauri has **no official support** for hosting WASM modules as plugins on the Rust side. However, several community projects demonstrate this pattern:

| Project                                                                    | Approach                                    |
| -------------------------------------------------------------------------- | ------------------------------------------- |
| [Orbis](https://github.com/cyberpath-HQ/orbis)                             | WASM-sandboxed plugins on Tauri backend     |
| [Omni](https://github.com/Omni-App-AI/Omni)                                | WASM-sandboxed AI agent plugins             |
| [tauri-plugin-wasmrpc](https://github.com/truelidatu/tauri-plugin-wasmrpc) | WASM frontend ↔ Tauri via tarpc + WebSocket |
| [Aurora Terminal](https://github.com/Aurora-Link-Org/Aurora-Terminal)      | WASM/Lua plugin system                      |

The typical architecture:

1. Load WASM module via `wasmtime` or `wasmer` at runtime
2. Define a shared WASM interface (WIT/WASI or custom ABI)
3. Host provides API bridge (commands for filesystem, networking, UI)
4. WASM module exports lifecycle hooks (`init`, `on_event`, etc.)

### Webview WASM (Implicit)

The Tauri webview (based on WebKit/Chromium) natively runs WASM. Any JavaScript WASM module (compiled from Rust, C++, AssemblyScript, etc.) runs in the webview without special Tauri support. This is the basis for Kunkun's Deno-based extension runtime.

---

## 9. Limitations for User-Facing Extensibility

Compared to an Obsidian-style system where end-users install community plugins at runtime, Tauri's plugin system lacks:

### Critical Gaps

| Gap                            | Obsidian/VS Code                                                | Tauri                                                     |
| ------------------------------ | --------------------------------------------------------------- | --------------------------------------------------------- |
| **Runtime plugin loading**     | Plugins loaded from filesystem at startup                       | Plugins compiled into binary at build time                |
| **Plugin sandbox/isolation**   | Extensions in separate process (VS Code) or renderer (Obsidian) | Plugins run as full Rust code in main process             |
| **Stable plugin ABI**          | JS/TS (V8 stable ABI)                                           | Rust has no stable ABI; dlopen fragile                    |
| **Activation events**          | Lazy load on first use of feature                               | All plugins loaded during `App::setup`                    |
| **User permission prompts**    | "This plugin would like to..." (Obsidian community plugins)     | Permissions are static config files, not user-facing      |
| **Marketplace/discovery**      | Built-in marketplace (VS Code, Obsidian)                        | No built-in marketplace API                               |
| **Extension UI contributions** | `registerView()`, `addCommand()`, `addSettingTab()`             | No equivalent — menu/tray/window are developer-configured |
| **Hot reload**                 | Extensions can be reloaded                                      | Requires app restart                                      |
| **Dependency isolation**       | Each extension has own `node_modules`                           | Shared Rust binary dependencies                           |

### Specific Technical Barriers

1. **No `App::register_plugin()` at runtime**: The `tauri::Builder::plugin()` method accepts `TauriPlugin<R>` which must exist before `run()` is called. There is no post-`run()` registration API.

2. **No WASM sandbox by default**: If plugins were WASM, you'd need a WASM runtime (wasmtime/wasmer) embedded in the Tauri app, plus an interface definition (WIT/WASI), plus a host-side bridge for every API surface.

3. **No frontend contribution points**: VS Code extensions register views, menus, keybindings via `contributes` in `package.json`. Obsidian plugins call `this.registerView()`, `this.addCommand()`, `this.addSettingTab()`. Tauri has no equivalent — menus, tray icons, and windows are created programmatically by the app.

4. **Permission system is developer-facing, not user-facing**: Capabilities are compile-time config files (`capabilities/main.json`). A user cannot be prompted "Allow plugin X to access files?" at runtime — the permission was already decided by the developer.

### Potential Paths Forward

Given Tauri's constraints, an app-level plugin system would need to be built **on top of** Tauri, not as part of it:

1. **JS/TS-only plugins** (like Kunkun): Extensions in sandboxed iframes/web workers, communicating via `postMessage`. Simple, secure, but limited to what JS can do.

2. **WASM-sandboxed plugins** (like Orbis): Host WASM modules in the Rust process via `wasmtime`/`wasmer`. Full capability control via WASI sandboxing. More complex but allows system-level functionality.

3. **Sidecar plugins**: Package each plugin as a separate binary. Tauri spawns them via the `shell` plugin. Communication via stdin/stdout or local socket. Isolation via process boundary.

4. **Hybrid**: Frontend-only plugins for UI/JS functionality + sidecar binaries for native functionality. The app provides a typed plugin API surface (commands, events, storage, UI contribution points).

---

## 10. Comparison

### Tauri Plugins vs VS Code Extension Model

**Source**: [VS Code Extension Host](https://code.visualstudio.com/api/advanced-topics/extension-host.md)

| Aspect                  | VS Code                                              | Tauri                                              |
| ----------------------- | ---------------------------------------------------- | -------------------------------------------------- |
| **Runtime**             | Separate Node.js process (`ExtensionHost`)           | Same process as main app                           |
| **Extension language**  | JavaScript/TypeScript                                | Rust + JS/TS (npm)                                 |
| **Activation**          | Lazy (on `activationEvents`)                         | Eager (all at startup)                             |
| **Sandbox**             | Process isolation from renderer                      | None                                               |
| **Permission model**    | Implicit (Node.js access to FS/shell)                | Explicit ACL (permissions + scopes + capabilities) |
| **Extension location**  | UI (`extensionKind: ["ui"]`) or workspace            | Compile-time only                                  |
| **API surface**         | Typed `vscode.*` namespace                           | Typed JS API + Rust commands                       |
| **Marketplace**         | Built-in                                             | None                                               |
| **Contribution points** | Views, commands, menus, keybindings, debuggers, etc. | No equivalent                                      |
| **Platform support**    | Desktop, Remote, Web                                 | Desktop + Mobile (iOS/Android)                     |

VS Code's extension model is the gold standard for desktop extensibility. Its key innovations (process isolation, lazy activation, typed API, contribution points) have no Tauri equivalents.

### Tauri Plugins vs Obsidian Plugin Model

**Source**: [Obsidian API README](https://github.com/obsidianmd/obsidian-api/blob/master/README.md), [Obsidian Getting Started](https://docs.obsidian.md/Plugins/Getting+started)

| Aspect               | Obsidian                                                                                     | Tauri                                        |
| -------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **Plugin structure** | `manifest.json` + `main.js`                                                                  | Cargo crate + npm package                    |
| **Language**         | JavaScript/TypeScript only                                                                   | Rust + JS/TS                                 |
| **Runtime**          | Same renderer process                                                                        | Same Rust process                            |
| **Sandbox**          | None (full Node.js access)                                                                   | None                                         |
| **Discovery**        | Community plugin browser + code review                                                       | None                                         |
| **Install flow**     | User clicks "Install" → download + enable                                                    | Requires app rebuild                         |
| **Lifecycle**        | `onload()` / `onunload()` hooks                                                              | `setup` / `on_drop`                          |
| **UI extension**     | `registerView()`, `addCommand()`, `addSettingTab()`, `addRibbonIcon()`, `addStatusBarItem()` | None                                         |
| **Event system**     | `app.on()`, `this.registerEvent()`, `this.registerDomEvent()`                                | `app.emit()` / `app.listen()`                |
| **Data persistence** | `this.loadData()` / `this.saveData()`                                                        | `app.manage()` (in-memory) or `store` plugin |
| **Security review**  | Required for community plugins                                                               | N/A (no community plugins)                   |

### Tauri Plugins vs Native Desktop Plugin Systems

| System                   | Plugin format      | Runtime loading       | Isolation               | ABI stability               |
| ------------------------ | ------------------ | --------------------- | ----------------------- | --------------------------- |
| **Tauri**                | Rust crate + npm   | No (compile-time)     | None                    | No (Rust has no stable ABI) |
| **Qt**                   | C++ shared library | Yes (`QPluginLoader`) | Process (optional)      | Requires ABI compatibility  |
| **Firefox WebExtension** | JS/HTML/CSS (XPI)  | Yes                   | Yes (process isolation) | Stable WebExtension API     |
| **Emacs**                | Emacs Lisp         | Yes                   | None                    | N/A (interpreted)           |
| **Neovim**               | Lua / VimScript    | Yes                   | None                    | Stable API                  |
| **VS Code**              | JS/TS package      | Yes (lazy)            | Yes (process isolation) | Stable `vscode.*` API       |

---

## Summary

**Tauri's plugin system is excellent for developer-time composition** — it's well-designed, secure (v2 ACL), cross-platform, and extensible via Rust + JS + Kotlin/Swift. The permission/capability system is more sophisticated than most desktop frameworks.

**Tauri's plugin system is not suitable for user-facing extensibility** without building significant infrastructure on top of it. The compile-time-only nature, lack of process isolation, absence of activation events, and missing contribution-point APIs mean that an Obsidian-style plugin ecosystem requires a custom plugin host — likely combining WASM sandboxing, a typed plugin API, and a JS/TS frontend extension model.

The community is already exploring these paths (Kunkun, Orbis, QuickPeach), demonstrating that user-facing extensibility is achievable on top of Tauri, just not as a first-class feature of the framework itself.
