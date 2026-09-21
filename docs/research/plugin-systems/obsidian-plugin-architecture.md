# Obsidian Plugin System Architecture

> **Research date:** September 2026
> **Status:** Comprehensive survey. Claims grounded in the official Obsidian developer documentation (fetched directly from `docs.obsidian.md`), the Obsidian Help site, the authoritative `obsidian.d.ts` type definitions (`obsidianmd/obsidian-api`), the community-plugin registry (`obsidianmd/obsidian-releases`), and Obsidian forum threads. Web search providers were rate-limited during the session; secondary sources (DeepWiki, community articles) were used where noted.

---

## Table of Contents

1. [Plugin API Surface](#1-plugin-api-surface)
2. [Plugin Manifest & Loading](#2-plugin-manifest--loading)
3. [Sandboxing & Security](#3-sandboxing--security)
4. [Plugin State & Persistence](#4-plugin-state--persistence)
5. [UI Integration Points](#5-ui-integration-points)
6. [Plugin Communication](#6-plugin-communication)
7. [Performance](#7-performance)
8. [Plugin Registry & Distribution](#8-plugin-registry--distribution)
9. [Known Limitations & Pain Points](#9-known-limitations--pain-points)
10. [CodeMirror 6 Integration (Obsidian does _not_ use Monaco)](#10-codemirror-6-integration-obsidian-does-not-use-monaco)
11. [Key Architectural Takeaways for Basalt](#11-key-architectural-takeaways-for-basalt)

---

## 1. Plugin API Surface

Obsidian plugins are TypeScript/JavaScript classes in the **same process and DOM as the app itself**. The API is a single flat namespace of exported classes/functions/constants from the `obsidian` npm package, whose public surface is exactly what is declared in `obsidian.d.ts`. The full surface enumerates ~300 exported symbols; the load-bearing categories:

### 1.1 The `Plugin` class (everything starts here)

Every plugin default-exports a subclass of `Plugin` (which itself extends `Component`). The instance receives `(app, manifest)` and exposes:

| Area                       | Members                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lifecycle                  | `async onload()`, `onunload()`, `onUserEnable()`, `onExternalSettingsChange?()`                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Registration               | `addCommand()` / `removeCommand()`, `addRibbonIcon()`, `addStatusBarItem()`, `addSettingTab()`, `registerView(type, factory)`, `registerHoverLinkSource()`, `registerExtensions(ext, viewType)`, `registerMarkdownPostProcessor(fn, sortOrder?)`, `registerMarkdownCodeBlockProcessor(lang, fn, sortOrder?)`, `registerBasesView()`, `registerEditorExtension(extension)`, `registerObsidianProtocolHandler(action, handler)`, `registerEditorSuggest(suggest)`, `registerCliHandler(command, desc, flags, handler)` |
| Persistence                | `loadData() → Promise<any>`, `saveData(data) → Promise<void>`                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| State                      | `app: App`, `manifest: PluginManifest`, `settings?: unknown` (conventional, not magical)                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Cleanup (from `Component`) | `registerEvent(EventRef)`, `registerDomEvent(el, evt, handler)`, `registerInterval(id)`, `addChild()/removeChild()`, `load()/unload()`                                                                                                                                                                                                                                                                                                                                                                               |

_Source: [Anatomy of a plugin](https://docs.obsidian.md/Plugins/Getting+started/Anatomy+of+a+plugin), `obsidian.d.ts` (Plugin, Component), [Manage plugin lifecycle](https://docs.obsidian.md/Plugins/Guides/Manage+plugin+lifecycle)_

### 1.2 The `App` object (`this.app`)

| Member                                                   | Purpose                                                           |
| -------------------------------------------------------- | ----------------------------------------------------------------- |
| `workspace: Workspace`                                   | Window/leaf/view tree, active file, events, layout                |
| `vault: Vault`                                           | File system abstraction over the vault folder                     |
| `metadataCache: MetadataCache`                           | Parsed metadata index: frontmatter, headings, links, tags, embeds |
| `fileManager: FileManager`                               | Typed file operations (create/rename/frontmatter processing)      |
| `keymap: Keymap`, `scope: Scope`                         | Keyboard shortcut handling                                        |
| `secretStorage: SecretStorage`                           | Vault-keyed secret store                                          |
| `loadLocalStorage(key)` / `saveLocalStorage(key, value)` | App-wide localStorage helpers                                     |
| `isDarkMode()`, `emulateMobile(bool)`                    | Theme / mobile emulation (devtools)                               |

_Source: `obsidian.d.ts` (`App`), [Mobile development](https://docs.obsidian.md/Plugins/Getting+started/Mobile+development)_

### 1.3 Vault & file system

- **Vault API (`app.vault`)** — `create/createFolder`, `read`/`cachedRead`/`readBinary`, `modify`/`append`/`process` (atomic read-modify-write), `delete`/`trash`, `rename`, `copy`, `getFileByPath`/`getFolderByPath`/`getAbstractFileByPath`, `getMarkdownFiles`/`getFiles`, `getResourcePath` (internal resource URL), file events (`create`, `modify`, `delete`, `rename`).
- **Adapter API (`app.vault.adapter`)** — lower-level `DataAdapter` (`FileSystemAdapter` on desktop, `CapacitorAdapter` on mobile). Only the Adapter can reach files in hidden folders; the Vault API only sees files visible in the app.
- The Vault API is **cached and serialized** (safe reads/writes against concurrent modification); the docs recommend it over the Adapter API. `Vault.process()` is preferred over `read`+`modify` because it guarantees the file didn't change in between.
- Plugins can also use **raw Node.js `fs` on desktop** (Node/Electron APIs) — this is what `isDesktopOnly` exists for.

_Source: [Vault](https://docs.obsidian.md/Plugins/Vault), [Plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines), [Submission requirements](https://docs.obsidian.md/Community+directory/Submission+requirements+for+plugins)_

### 1.4 Editor API

- `Editor` abstract class: `getCursor`, `getSelection`, `replaceRange`, `replaceSelection`, `getLine`, `setValue`, `undo`, plus EditorPosition/EditorRange/EditorSelection types. This is an **abstraction bridge** over CodeMirror (see §10).
- `MarkdownView` / `MarkdownEditView` / `MarkdownPreviewView` give access to the active document and its editor.
- `EditorSuggest` (abstract) + `registerEditorSuggest()` — autocomplete/suggestion popovers triggered by editor state.
- `MarkdownRenderer.render(app, markdown, el, sourcePath, component)` — render Markdown (incl. embeds) inside plugin UI.
- Markdown post-processors (`registerMarkdownPostProcessor`) and code-block processors (`registerMarkdownCodeBlockProcessor`) — DOM-level transforms for Reading view.

_Source: [Editor](https://docs.obsidian.md/Plugins/Editor/Editor), [Markdown post processing](https://docs.obsidian.md/Plugins/Editor/Markdown+post+processing), `obsidian.d.ts`_

### 1.5 Workspace manipulation

`Workspace` (a tree of `WorkspaceSplit`/`WorkspaceTabs` parents and `WorkspaceLeaf` leaves, with left/right/root docks):

- `getLeaf(newLeaf?)`, `getLeftLeaf()` / `getRightLeaf()`, `createLeafInParent()`, `splitActiveLeaf()`, `duplicateLeaf()`
- `revealLeaf()`, `setActiveLeaf()`, `getActiveViewOfType<T>()`, `getActiveFile()`, `iterateAllLeaves()`, `getLeavesOfType()`, `detachLeavesOfType()`
- `getLayout()` / `changeLayout()` — serialize/restore the whole workspace
- `moveLeafToPopout()` / `openPopoutLeaf()` — multi-window support
- `onLayoutReady(cb)` — deferred callback after startup layout
- Events (see §6)

_Source: [Workspace](https://docs.obsidian.md/Plugins/User+interface/Workspace), `obsidian.d.ts`_

### 1.6 UI building blocks

`Setting` + `SettingGroup` (rows with name/desc/control), `ButtonComponent`, `TextComponent`, `TextAreaComponent`, `ToggleComponent`, `DropdownComponent`, `SliderComponent`, `ColorComponent`, `ProgressBarComponent`, `ExtraButtonComponent`, `SearchComponent`, `MomentFormatComponent`, `SecretComponent`; `Modal`, `SuggestModal`, `FuzzySuggestModal`; `Notice` (toast); `Menu`/`MenuItem` (context menus); `HoverPopover`; `StatusBar` items; `Platform`, `moment`, `Keymap`, `Scope`.

### 1.7 Utility functions

`request()` / `requestUrl()` (fetch wrapper), `normalizePath()`, `getAllTags()`, `htmlToMarkdown()`, `parseYaml()`/`stringifyYaml()`, `parseFrontMatter*` helpers, `sanitizeHTMLToDom()`, `setIcon()`/`addIcon()`/`getIcon()`, `renderResults()`, `prepareFuzzySearch()`/`prepareSimpleSearch()`, `requireApiVersion()`, `debounce()`, `loadPrism()`/`loadMathJax()`/`loadMermaid()` etc.

_Source: `obsidian.d.ts` (complete export list), [Icons](https://docs.obsidian.md/Plugins/User+interface/Icons), [HTML elements](https://docs.obsidian.md/Plugins/User+interface/HTML+elements)_

---

## 2. Plugin Manifest & Loading

### 2.1 On-disk layout

A plugin is simply a folder in the vault's config directory:

```
<vault>/.obsidian/plugins/<plugin-id>/
├── manifest.json      # metadata (required)
├── main.js            # bundled plugin code (required)
└── styles.css         # plugin styles, injected automatically when present (optional)
```

The folder name must match the `id` in `manifest.json` (otherwise callbacks like `onExternalSettingsChange` won't fire). Plugins are discovered by enumerating this directory; there is no compile step at load time — `main.js` is a **bundled** CommonJS file (esbuild/rollup/webpack output) whose default export is the `Plugin` subclass.

_Source: [Build a plugin](https://docs.obsidian.md/Plugins/Getting+started/Build+a+plugin), [HTML elements](https://docs.obsidian.md/Plugins/User+interface/HTML+elements), [Manifest](https://docs.obsidian.md/Reference/Manifest)_

### 2.2 `manifest.json` schema

| Property        | Type             | Required      | Notes                                                                                                        |
| --------------- | ---------------- | ------------- | ------------------------------------------------------------------------------------------------------------ |
| `id`            | string           | Yes (plugins) | Lowercase letters + hyphens only; cannot end in `plugin`; cannot contain `obsidian`; unique across directory |
| `name`          | string           | Yes           | Display name; no "Plugin"/"Obsidian" wording; unique                                                         |
| `version`       | string           | Yes           | SemVer `x.y.z`; must match the GitHub release tag at runtime                                                 |
| `minAppVersion` | string           | Yes           | Oldest Obsidian build the plugin supports                                                                    |
| `description`   | string           | Yes (plugins) | ≤250 chars, sentence case                                                                                    |
| `author`        | string           | Yes           |                                                                                                              |
| `authorUrl`     | string           | No            |                                                                                                              |
| `isDesktopOnly` | boolean          | Yes (plugins) | `true` if the plugin uses Node/Electron APIs (unavailable on mobile)                                         |
| `fundingUrl`    | string \| object | No            | Single URL or named URL map                                                                                  |

A companion `versions.json` maps `"plugin-version": "minimum-obsidian-version"` so older app builds can be served the newest _compatible_ plugin release.

_Source: [Manifest](https://docs.obsidian.md/Reference/Manifest), [obsidian-sample-plugin](https://github.com/obsidianmd/obsidian-sample-plugin) (`manifest.json`, `versions.json`, README)_

### 2.3 Lifecycle

```
Enable plugin        → Plugin constructed (app, manifest) → onload()
Disable plugin       → onunload()  → Component unloads all registered children/resources
Quit / restart       → onunload() then fresh construct + onload()
Update (in-place)    → onunload() → new code → onload(); open leaves are reinitialized at their original positions
```

- `onload()` is where everything is registered. Per the load-time guide it **should only register** (commands, views, processors) and do nothing expensive — Obsidian loads _all enabled plugins before the user can interact_.
- `onunload()` must release everything. `Component` automation (`registerEvent`, `registerDomEvent`, `registerInterval`, child components) makes this largely automatic; resources created outside those helpers (web workers, sockets, libraries, WASM) need manual teardown.
- **Leaves a plugin created persist after disable** unless the plugin detaches them (`leaf.detach()` / `workspace.detachLeavesOfType()`); the guidelines explicitly warn _not_ to detach leaves inside `onunload` (they reinitialize on update anyway, and users lose their layout position).
- `manifest.json` changes require a full app restart; `main.js` changes only need a plugin toggle or "Reload app without saving". The community `Hot-Reload` plugin automates rebuild→reload during development.
- Since v1.7.2 every view starts as a lazy `DeferredView` and is swapped for the real instance only when visible (§7).

_Source: [Anatomy of a plugin](https://docs.obsidian.md/Plugins/Getting+started/Anatomy+of+a+plugin), [Manage plugin lifecycle](https://docs.obsidian.md/Plugins/Guides/Manage+plugin+lifecycle), [Development workflow](https://docs.obsidian.md/Plugins/Getting+started/Development+workflow), [Optimize plugin load time](https://docs.obsidian.md/Plugins/Guides/Optimize+plugin+load+time), [Plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines), [Defer views](https://docs.obsidian.md/Plugins/Guides/Defer+views)_

---

## 3. Sandboxing & Security

### 3.1 There is no sandbox, and no permission model

From Obsidian's own help page:

> Due to technical limitations, Obsidian cannot reliably restrict plugins to specific permissions or access levels. This means that plugins will inherit Obsidian's access levels. Community plugins can access files on your computer, connect to the internet, and install additional programs.

There is **no per-plugin permission system** (nothing like browser-extension `permissions` or Android runtime grants), no capability declarations in the manifest, and no DOM isolation. Plugins run as ordinary JavaScript in the app's own renderer process/DOM, with Node.js available (desktop Electron build). Obsidian's _official_ security posture is therefore trust-based:

1. **Restricted Mode** — a global on/off switch. When on, community plugins stay installed but are completely ignored (not loaded).
2. **Review pipeline** — every plugin version is automatically scanned for vulnerabilities, code quality issues, and malware; results shown as a "safety scorecard" on the directory page. Manual review only for popular, featured, or flagged plugins.
3. **Developer policies** — no code obfuscation, no client-side telemetry, no self-install/self-update of dependencies, no internet-loaded ads; network use, out-of-vault file access, paid features, and server-side telemetry require README disclosure.
4. **No auto-updates** — updates are user-initiated, which limits silent supply-chain propagation (at the cost of patch lag).

_Source: [Plugin security (Obsidian Help)](https://obsidian.md/help/plugin-security), [Community plugins (Obsidian Help)](https://obsidian.md/help/community-plugins), [Developer policies](https://docs.obsidian.md/Community+directory/Developer+policies)_

### 3.2 What plugins can actually touch

- **All vault files** (via `app.vault` and raw `fs`), plus **any file the OS user can read** (Node.js `fs` unrestricted on desktop).
- **The network** (`fetch`, `requestUrl`, sockets, WebSockets) in both directions.
- **Spawning programs** (Node `child_process` on desktop) — the help page itself lists "install additional programs".
- **DOM of the app itself** — plugins can restyle/relayout Obsidian's own UI via injected CSS/DOM (this is how Hider/Ribbon Organizer-style plugins work).
- Electron APIs (desktop only): clipboard, webviews, dialogs, etc. On **mobile** (Capacitor webview + JS runtime), Node/Electron APIs are absent — `fs`, `crypto`, `os` crash the plugin; hence `isDesktopOnly`.

### 3.3 Secret handling

`SecretStorage` (exposed on `App`) is a centralized, vault-keyed secret store; `SecretComponent` is a settings control that references a secret **by name**, so plugin `data.json` holds names, not values. Obsidian docs strongly recommend it over storing API keys in `data.json` (plaintext). The security guidelines also mandate building DOM via `createEl()`/`createDiv()` instead of `innerHTML`/`insertAdjacentHTML` to avoid XSS that would escalate to RCE (plugins run with app privileges).

_Source: [Store secrets](https://docs.obsidian.md/Plugins/Guides/Store+secrets), [Plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines)_

### 3.4 Community criticism & incidents

- The lack of a permission model is the ecosystem's most persistent criticism. Community proposals include manifest-declared permissions, real sandboxing (vault-only + network-blocked), and tiered/curated registries; users today mitigate with AppArmor, Flatpak+Flatseal, or running Obsidian in a VM/sandbox. Obsidian's counter-position is that its own supply-chain hygiene (few dependencies, pinned lockfiles, no postinstall scripts, delayed upgrade cycles) reduces attack surface of the core app.
- In 2026, security researchers reported the **PHANTOMPULSE RAT campaign**: malware distributed via malicious Obsidian community plugins, exploiting the absence of sandboxing for arbitrary command execution. (Community-reported campaign write-up; primary confirmation not obtained during this session.)
- For Basalt's design, the lesson is well documented: a workspace app whose plugins have unmediated host access is only as secure as its review+trust model.

_Source: [BigGo analysis of the security debate](https://biggo.com/news/202509200713_Obsidian_Plugin_Security_Concerns), [The Coders Blog: PHANTOMPULSE RAT](https://thecodersblog.com/obsidian-plugin-security-vulnerability-2026/), [Reddit: "We need plugin sandboxing"](https://www.reddit.com/r/ObsidianMD/comments/15x8d9z/we_need_plugin_sandboxing/), [Reddit: sandboxing Obsidian](https://www.reddit.com/r/ObsidianMD/comments/unbwdm/sandboxing_obsidian_to_protect_from_malicious/)_

---

## 4. Plugin State & Persistence

### 4.1 Plugin data (`data.json`)

`plugin.loadData()` / `plugin.saveData(data)` read/write a JSON file at `<vault>/.obsidian/plugins/<plugin-id>/data.json`. This is the canonical plugin persistence:

```ts
const DEFAULT_SETTINGS = { mySetting: 'default' };
async loadSettings() { this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData()); }
async saveSettings() { await this.saveData(this.settings); }
```

Notes:

- Storage is JSON-serializable only — no binary, no partial objects (whole-file writes).
- No cache/temp distinction exists in the API: plugin authors asking for a separate "cache.json" or a disk-cache API is an open forum request.
- `onExternalSettingsChange()` is invoked when `data.json` is modified outside the plugin (e.g. by another plugin or manual edit), enabling sync with the running instance.

### 4.2 Settings UI

- Imperative: `PluginSettingTab` subclass + `Setting`/`SettingGroup` builders; the settings are just a plain object the plugin persists itself.
- Declarative (Obsidian ≥1.13.0, preferred for new code): override `getSettingDefinitions()` and Obsidian renders controls, binds them to `this.plugin.settings[key]`, and calls `saveData()` automatically per change. Control types: toggle, text, textarea, number, slider, dropdown, file, folder, color; plus groups, lists, sub-pages, custom `render` callbacks (must self-save), `validate` callbacks, and conditional `visible`/`enabled` predicates.
- Style rules are enforced by review: save on change (not on submit), sentence case, no top-level heading, one control per row.

### 4.3 Other persistence surfaces

- **Workspace layout**: Obsidian persists the whole workspace (open leaves, sizes, view states) to `.obsidian/workspace.json`; custom views serialize their state via `getState()`/`setState()`, so a plugin view's state survives restart if the plugin implements those.
- **App-level localStorage** via `app.loadLocalStorage`/`saveLocalStorage` (per-app, used by core).
- **IndexedDB**: Obsidian's own backend store for Sync state and the **metadata cache** (maintained automatically; rebuildable from settings).
- **SecretStorage**: vault-keyed secrets (see §3.3).

_Source: [Settings](https://docs.obsidian.md/Plugins/User+interface/Settings), [How Obsidian stores data](https://obsidian.md/help/data-storage), [Workspace](https://docs.obsidian.md/Plugins/User+interface/Workspace), [Forum: separate plugin data.json into settings and cache](https://forum.obsidian.md/t/separate-plugin-data-json-into-settings-and-cache-files/113285), `obsidian.d.ts`_

---

## 5. UI Integration Points

| Integration                   | API                                                                                                                                                                                                      | Notes                                                                                                                                                                                     |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ribbon icons**              | `plugin.addRibbonIcon(iconName, title, cb)`                                                                                                                                                              | Left sidebar actions; users can hide/reorder; docs advise pairing with a command                                                                                                          |
| **Status bar**                | `plugin.addStatusBarItem()`                                                                                                                                                                              | Returns `HTMLElement`; **not available on mobile**                                                                                                                                        |
| **Custom views**              | `ItemView` subclass + `plugin.registerView(type, factory)`; open via `workspace.getRightLeaf(false).setViewState({type, active:true})` + `revealLeaf()`                                                  | Views live in leaves in root/left/right docks; singleton-by-type via `getLeavesOfType()`; `VIEW_TYPE_*` string identifiers; state via `getState`/`setState`; leaf cleanup is plugin's job |
| **Modals**                    | `Modal` (info/input), `SuggestModal` (list picker), `FuzzySuggestModal` (fuzzy picker)                                                                                                                   | `.open()`/`.close()`; `contentEl` for body                                                                                                                                                |
| **Notices (toasts)**          | `new Notice(msg, timeout?)`                                                                                                                                                                              | Top-right transient messages                                                                                                                                                              |
| **Context menus**             | `Menu` + `menu.showAtMouseEvent()/showAtPosition()`; extend native menus via workspace events `file-menu`, `files-menu`, `editor-menu`, `url-menu`                                                       |                                                                                                                                                                                           |
| **Hover popovers**            | `HoverPopover`; `registerHoverLinkSource()` to emit `hover-link` events (works with core Page Preview)                                                                                                   |                                                                                                                                                                                           |
| **Markdown inside plugin UI** | `MarkdownRenderer.render(...)` (needs owning `Component`)                                                                                                                                                | Embeds, wikilinks, callouts all work                                                                                                                                                      |
| **Command palette / hotkeys** | `plugin.addCommand({id, name, callback                                                                                                                                                                   | checkCallback                                                                                                                                                                             | editorCallback | editorCheckCallback, hotkeys})` | Commands are auto-prefixed with plugin id; `Mod` = Ctrl/Cmd; editor commands only show with an active editor |
| **Settings tab**              | `plugin.addSettingTab(new PluginSettingTab(...))`                                                                                                                                                        | See §4.2                                                                                                                                                                                  |
| **Editor (Live Preview)**     | `registerEditorExtension()`, `EditorSuggest`, decorations, widgets                                                                                                                                       | See §10                                                                                                                                                                                   |
| **Reading view**              | `registerMarkdownPostProcessor(fn, sortOrder?)`, `registerMarkdownCodeBlockProcessor(lang, fn, sortOrder?)`                                                                                              | DOM-level post-processing; code blocks can be fully custom-rendered (the mechanism behind Mermaid, dataview-style blocks)                                                                 |
| **Icons & styling**           | `addIcon()`/`setIcon()` (Lucide icon set, ≤v0.446), `styles.css` auto-injected, CSS variables (`--background-modifier-border`, `--text-muted`, …), `createEl()`/`createDiv()`/`createSpan()` DOM helpers | styles.css is **global** — plugins must namespace their classes                                                                                                                           |
| **Pop-out windows**           | `workspace.moveLeafToPopout()/openPopoutLeaf()`; `WorkspaceWindow`                                                                                                                                       | Multi-window plugins (desktop)                                                                                                                                                            |
| **obsidian:// URIs**          | `plugin.registerObsidianProtocolHandler(action, handler)`                                                                                                                                                | Deep links into the app                                                                                                                                                                   |
| **CLI**                       | `plugin.registerCliHandler(command, desc, flags, handler)`                                                                                                                                               | Newer: exposes plugin commands to the `obsidian` CLI                                                                                                                                      |
| **Bases views**               | `registerBasesView()` + `BasesView` base class                                                                                                                                                           | Custom database/table views (Bases feature)                                                                                                                                               |

_Source: [User interface](https://docs.obsidian.md/Plugins/User+interface/About+user+interface), [Commands](https://docs.obsidian.md/Plugins/User+interface/Commands), [Views](https://docs.obsidian.md/Plugins/User+interface/Views), [Modals](https://docs.obsidian.md/Plugins/User+interface/Modals), [Context menus](https://docs.obsidian.md/Plugins/User+interface/Context+menus), [Ribbon actions](https://docs.obsidian.md/Plugins/User+interface/Ribbon+actions), [Status bar](https://docs.obsidian.md/Plugins/User+interface/Status+bar), [HTML elements](https://docs.obsidian.md/Plugins/User+interface/HTML+elements), [Icons](https://docs.obsidian.md/Plugins/User+interface/Icons), [Support pop-out windows](https://docs.obsidian.md/Plugins/Guides/Support+pop-out+windows), `obsidian.d.ts`_

---

## 6. Plugin Communication

### 6.1 The event system

`Events` is the base class providing `on(name, cb, ctx?) → EventRef`, `off`, `offref`, and **`trigger(name, ...data)`**. It is inherited by `Vault`, `Workspace`, and `MetadataCache`. Plugins subscribe with `app.vault.on(...)` / `app.workspace.on(...)` and **must** funnel every subscription through `registerEvent()` so it dies with the plugin.

Standard event families (names are literal strings):

- **Vault**: `create`, `modify`, `delete`, `rename` (on `TAbstractFile`); plus a `vault.on('create')` caveat: during startup Obsidian fires `create` for every file — react only after `onLayoutReady` / `workspace.layoutReady`.
- **Workspace**: `file-open`, `active-leaf-change`, `layout-change`, `resize`, `css-change`, `editor-change`, `quick-preview`, `window-open`/`window-close`, and menu hooks `file-menu`, `files-menu`, `editor-menu`, `url-menu`.
- **MetadataCache**: `changed`, `resolved`, etc.

### 6.2 Custom events — the official inter-plugin channel

Because `Events.trigger(name, ...data)` is public and un-restricted, any plugin can publish app-wide events:

```ts
this.app.workspace.trigger("my-plugin:event", payload); // publisher
this.app.workspace.on("my-plugin:event", (payload) => {}); // subscriber(s)
```

This is the _documented_ (if under-advertised) mechanism for plugin↔plugin pub/sub. Note it is **in-memory only** — no persistence, no ordering guarantees, and nothing for late subscribers.

### 6.3 Informal patterns (widely used, partially undocumented)

- **Direct instance access**: `app.plugins.plugins[pluginId]` reaches another loaded plugin's instance, letting plugins call each other's exposed methods (`const api = (app.plugins.plugins['dataview'] as any).api`). `app.plugins` is **not in `obsidian.d.ts`** — it is an undocumented internal that the community relies on.
- **Global namespace APIs**: plugins expose `window['my.plugin.api.v0']` (versioned keys) and consumers import wrapper functions from an npm package that reads the global. Standardized naming convention (`name.api.version`) mitigates collisions.

### 6.4 Cross-process

- `registerObsidianProtocolHandler` for `obsidian://` deep links (external apps → plugin).
- `registerCliHandler` for `obsidian` CLI commands (terminal → plugin; Obsidian's newer CLI feature).
- No official remote/off-process plugin communication — everything is same-process.

_Source: [Events](https://docs.obsidian.md/Plugins/Events), `obsidian.d.ts` (`Events.on/trigger`, `Vault extends Events`, `Workspace extends Events`), [Forum: Inter-plugin Communication](https://forum.obsidian.md/t/inter-plugin-communication-expose-api-to-other-plugins/23618), [Context menus](https://docs.obsidian.md/Plugins/User+interface/Context+menus)_

---

## 7. Performance

### 7.1 Startup model: plugins gate the app

Obsidian deliberately loads **all enabled plugins before the user can interact** (documented in the load-time optimization guide). This means plugin quality directly determines startup latency — the opposite of VS Code's lazy activation. Mitigations Obsidian provides/advises:

- **Keep `onload()` a registration-only function** — no heavy compute, no data fetching, no view construction.
- **Defer work to `onLayoutReady()`** — the first callback after the app finishes loading; also the correct place to register `vault.on('create')` handlers to avoid the startup file-creation storm.
- **Production + minified builds** — shipped `main.js` size directly affects disk read + parse time.
- **Windowed views**: since **v1.7.2** all views are created as lightweight `DeferredView` placeholders; the real view instance is constructed only when its tab becomes visible. Consequences for plugin authors: always `instanceof`-check `leaf.view`, `await workspace.revealLeaf(leaf)` before talking to a view, or `leaf.loadIfDeferred()` (opt-out, sparingly).
- **View constructors matter**: reopening the user's previous workspace reconstructs views, so a heavy view constructor slows every startup.
- The community gap is real: laziness beyond view deferral isn't built in; the **Lazy Plugin Loader** community plugin adds a configurable post-startup delay for plugin loading and is widely praised (thread reports 1.8s→0.3s desktop, 6.5s→1.0s mobile).

### 7.2 Rendering performance

- **CM6 viewport rendering**: the editor renders only the visible range (+margin) of the document, which is how "millions of lines" files stay editable. Plugin decorations should be **viewport-scoped** (view plugins recompute on `viewportChanged`) rather than whole-document (state fields) when possible.
- Editor extensions attach per-open-editor; `updateOptions()` reconfigures registered extensions without reloading the app.
- `registerEditorExtension` extensions are shared across all editors, so their per-`EditorView` instances are naturally scoped to visible documents.

### 7.3 Runtime hygiene

- `Component` registration APIs (`registerEvent`, `registerDomEvent`, `registerInterval`) auto-clean on unload, preventing leak accumulation across enable/disable cycles — the documented #1 leak source is listeners/watchers left behind by disabled plugins.
- `cachedRead()` avoids repeated disk hits within a session; the Vault API serializes file ops to avoid races.
- **Web Workers are allowed and supported** (confirmed by Obsidian dev in forum) — plugins can spawn workers for CPU-heavy work (WASM/inference/dataview-style indexing). There is no bundled worker infrastructure; plugins bring their own, and must terminate them in `onunload`. Reality check from the thread: heavy on-main-thread compute (e.g., onnxruntime inference without workers) freezes the whole UI for seconds.
- `debounce()`/`registerInterval` are provided for throttled reactivity.

_Source: [Optimize plugin load time](https://docs.obsidian.md/Plugins/Guides/Optimize+plugin+load+time), [Defer views](https://docs.obsidian.md/Plugins/Guides/Defer+views), [Viewport](https://docs.obsidian.md/Plugins/Editor/Viewport), [Decorations](https://docs.obsidian.md/Plugins/Editor/Decorations), [Manage plugin lifecycle](https://docs.obsidian.md/Plugins/Guides/Manage+plugin+lifecycle), [Forum: Can plugins use Web Worker?](https://forum.obsidian.md/t/can-plugins-use-web-worker/81040), [Forum: Lazy Plugin Loader](https://forum.obsidian.md/t/new-plugin-make-your-obsidian-start-up-super-fast/87627), [Vault](https://docs.obsidian.md/Plugins/Vault)_

---

## 8. Plugin Registry & Distribution

### 8.1 The registry

- **Directory**: `community.obsidian.md` — the official catalog, browsable in-app and on the web.
- **Registry data**: the `obsidianmd/obsidian-releases` GitHub repo holds `community-plugins.json` — as of September 2026, **7,685 plugin entries**, each `{id, name, author, description, repo}` (themes are a parallel list). The directory site is generated from this; per-plugin pages show description, author, releases, and the **safety scorecard**.
- **Installation is GitHub-release-based**: the directory processes `manifest.json` at HEAD of the repo's default branch; when a user installs, Obsidian downloads `main.js`, `manifest.json`, and `styles.css` from the GitHub release whose **tag equals the manifest `version`**. Updates are the same download mechanism — **manually initiated** ("Check for updates"; no auto-update, by security policy).

### 8.2 Submission pipeline

1. Public GitHub repo with `README.md`, `LICENSE`, `manifest.json` (official sample-plugin template exists; built with esbuild, `version-bump.mjs`).
2. Cut a GitHub release tagged `x.y.z` (matches manifest) with `main.js`, `manifest.json`, `styles.css` attached.
3. Submit via the directory; link GitHub identity (verifies repo ownership).
4. **Automated review** every version: sections _Manifest_, _Releases_, _Source code_, _Build verification_ (runs `build`/`build:plugin`/`compile`), producing Error/Warning/Recommendation/Pass. Scans for malware, vulnerabilities, policy violations (obfuscation, telemetry, ads, self-update, out-of-vault file access without disclosure).
5. Publish once; all later versions publish automatically on release. No resubmission needed per release.
6. Guidelines enforcement is real: placeholder class names, console logging, `innerHTML`, default hotkeys, incorrect callback types, and `workspace.activeLeaf` access are all review-blocking findings.
7. **Beta testing**: Obsidian has no official beta channel — developers distribute preview builds via the community **BRAT** plugin; **Hot-Reload** covers local dev.
8. Violations/abandonment → delisting; malicious → immediate removal.

_Source: [Submit your plugin](https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin), [Submission requirements for plugins](https://docs.obsidian.md/Community+directory/Submission+requirements+for+plugins), [Developer policies](https://docs.obsidian.md/Community+directory/Developer+policies), [FAQ](https://docs.obsidian.md/Community+directory/Frequently+asked+questions), [Plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines), [Beta-testing plugins](https://docs.obsidian.md/Plugins/Releasing/Beta-testing+plugins), [obsidian-releases/community-plugins.json](https://github.com/obsidianmd/obsidian-releases), [obsidian-sample-plugin](https://github.com/obsidianmd/obsidian-sample-plugin)_

---

## 9. Known Limitations & Pain Points

Compiled from official guidance, forum threads, and the API shape itself:

1. **No permissions/sandbox** — the ecosystem's defining complaint (§3). Plugin devs _can_ touch anything; users have only a global restricted-mode switch. DeepWiki/community articles echo this as the top architectural criticism. (Forum/security sources above.)
2. **No uninstall hook** — plugins cannot run cleanup on uninstall (`onunload` fires on disable, not on uninstall); leftover localStorage/IndexedDB data is common; devs resort to monkey-patching `uninstallPlugin`. (Forum thread 66054, actionable suggestion `onUninstall`.)
3. **Post-processor ordering** — `registerMarkdownPostProcessor` hooks _always run after_ Obsidian's base Markdown→HTML conversion, so custom syntax that overlaps Markdown (`{==`, `==}`) arrives pre-mangled; there is no pre-processing hook. Same thread.
4. **Unyped internals** — the CM6 instance is reachable only via `@ts-expect-error view.editor.cm`; many behaviors (paste events carrying no `userEvent`) forced prototype monkey-patching until fixed. (Forum thread 66054.)
5. **No built-in lazy loading of plugins** — all plugins must initialize before first interaction; community built Lazy Plugin Loader to compensate (§7.1).
6. **Manual reload / restart friction** — code changes need toggle or "Reload app without saving"; `manifest.json` changes need a full restart; Hot-Reload is third-party. (Official docs.)
7. **Leaf/workspace lifecycle traps** — plugin leaves persist after disable (leakage unless detached), detaching in `onunload` loses user layout, `DeferredView` broke `leaf.view` assumptions in 1.7.2, and guidelines ban `workspace.activeLeaf` access. (Official guidelines + defer-views guide.)
8. **No auto-updates** — deliberate, but means security fixes spread slowly; users run outdated plugin versions by default.
9. **Global CSS / no style isolation** — `styles.css` is injected into the app document; class collisions across plugins and with the app itself are a real hygiene burden (docs advise namespacing).
10. **Mobile is a second-class target** — no Node/Electron APIs (`isDesktopOnly`), no status bar items, iOS regex lookbehind gaps, mobile webview debugging only via remote inspection. (Official mobile docs.)
11. **No unified note-data API** — `metadataCache` gives parsed metadata but a complete, typed document model API is a recurring request ("Why is there no API to get a unified version of the data of a note?"). (Forum search results.)
12. **Faith in the automated review** — the directory is effectively self-publishing after an automated scan; manual review is limited to popular/flagged plugins. The 2026 PHANTOMPULSE campaign demonstrated malicious plugins reaching users. (§3.4.)
13. **Secret handling only recently first-class** — before `SecretStorage`, API keys lived plaintext in `data.json`; migration is still plugin-by-plugin.
14. **Docs/typings drift** — deepwiki and plugin-dev threads repeatedly note APIs documented only in `obsidian.d.ts` (e.g., `app.plugins`) and features (Bases, CLI handlers, SecretStorage) ahead of the narrative docs.

_Source: [Forum: API issues and suggestions](https://forum.obsidian.md/t/api-issues-and-suggestions/66054), [Forum: Inter-plugin Communication](https://forum.obsidian.md/t/inter-plugin-communication-expose-api-to-other-plugins/23618), [Plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines), [Defer views](https://docs.obsidian.md/Plugins/Guides/Defer+views), [Mobile development](https://docs.obsidian.md/Plugins/Getting+started/Mobile+development), [DeepWiki: obsidian-api](https://deepwiki.com/obsidianmd/obsidian-api/3.2-plugin-lifecycle)_

---

## 10. CodeMirror 6 Integration (Obsidian does _not_ use Monaco)

Obsidian's editor is **CodeMirror 6 (CM6)**, not Monaco. The `Editor` class in the API exists precisely to bridge CM6 and the legacy CM5 desktop editor; every plugin-facing "editor extension" _is_ a CM6 extension. Key facts:

- **No Monaco anywhere** in Obsidian's editor stack — this is a deliberate choice for Markdown editing (document model, viewport rendering of huge documents, syntax-tree-driven decorations). A Basalt team considering Monaco must treat Obsidian as a CM6 reference, not a Monaco reference.
- **Loading**: `registerEditorExtension(extension)` in `onload` registers a CM6 `Extension` onto every Markdown editor (Live Preview). `updateOptions()` reconfigures in place.
- **Extension categories** (each is a standard CM6 concept, directly documented for Obsidian):
  - **View plugins** — `PluginValue` class + `ViewPlugin.fromClass()`, lifecycle `constructor → update(ViewUpdate) → destroy()`. Run after viewport recomputation; can read `view.visibleRanges` but cannot change layout (no line/block inserts).
  - **State fields** — `StateField.define({create, update, provide})`; manage document-scoped custom state; dispatched via `view.dispatch({effects: [StateEffect.define<number>().of(n)]})` within transactions. Required for changes that alter vertical layout.
  - **Decorations** — `Decoration.mark / widget / replace / line`; provided _from_ a state field (`provide: EditorView.decorations.from(field)`) or _from_ a view plugin (`PluginSpec.decorations`). Widgets are HTML (`WidgetType.toDOM`). Viewport-scoped view-plugin decorations are the performance-recommended pattern (spellcheck analogy in docs: full-document state field vs. viewport-only view plugin).
- **Syntax access**: `syntaxTree(state)` from `@codemirror/language` (Obsidian ships its own Markdown parser as a CM6 language package). `syntaxTree().iterate()` with ranges is the canonical way to find nodes for decoration.
- **EditorSuggest** — Obsidian's own abstraction above CM6 for suggestion popovers (`trigger` on keypress, position in document, render + choose); `registerEditorSuggest()` handles lifecycle.
- **Outward communication** — commands/ribbon actions reach the live CM6 instance through `view.editor.cm as EditorView` (untyped), then `editorView.plugin(pluginInstance)` / `editorView.dispatch(...)`.
- **Reading view is not the editor** — Reading view renders via Markdown + `MarkdownPreviewRenderer`/`MarkdownRenderer`, extendable by post-processors (DOM level), while Live Preview is CM6 decorations. Plugins must pick the right layer: post-processor for Reading view, editor extension for Live Preview.
- The `obsidian` npm package **re-exports** CM6 packages (`@codemirror/state`, `@codemirror/view`, `@codemirror/language` are direct dev dependencies of every plugin project).

_Source: [Editor](https://docs.obsidian.md/Plugins/Editor/Editor), [Editor extensions](https://docs.obsidian.md/Plugins/Editor/Editor+extensions), [View plugins](https://docs.obsidian.md/Plugins/Editor/View+plugins), [State fields](https://docs.obsidian.md/Plugins/Editor/State+fields), [State management](https://docs.obsidian.md/Plugins/Editor/State+management), [Decorations](https://docs.obsidian.md/Plugins/Editor/Decorations), [Viewport](https://docs.obsidian.md/Plugins/Editor/Viewport), [Communicating with editor extensions](https://docs.obsidian.md/Plugins/Editor/Communicating+with+editor+extensions), [Markdown post processing](https://docs.obsidian.md/Plugins/Editor/Markdown+post+processing)_

---

## 11. Key Architectural Takeaways for Basalt

1. **Same-process, full-trust plugin model**: Obsidian's plugins are unbundled JS in the app's own DOM with Node access. It is the _simplest_ model to build and the _weakest_ security story — Basalt's sandboxing decision (if any) is the single biggest differentiator available.
2. **Manifest = folder convention**: `manifest.json` + `main.js` + `styles.css` in a named folder under a config dir; no package manager, no install step beyond file placement. Enabling/disabling is a directory scan + toggle. Distribution rides on GitHub releases, not a store.
3. **Registration-based API**: almost every capability is a _registration_ (`addCommand`, `registerView`, `registerEditorExtension`, `registerMarkdownPostProcessor`) with automatic un-registration on unload — a Component tree with `registerEvent/registerInterval/registerDomEvent` owning resource lifecycle. This is the pattern that keeps a hot-reloadable plugin system from leaking.
4. **Component lifecycle discipline** is the #1 correctness concern in plugin QA: `onload`/`onunload` paired with a child-component hierarchy, ownership passed to APIs (`MarkdownRenderer.render(..., component)`).
5. **Events as the integration bus**: one `Events` base (`on/off/trigger`) shared by Vault/Workspace/MetadataCache; custom string events for plugin↔plugin pub/sub; registries of literal event names.
6. **Editor extensibility = open the editor's extension API** (CM6) rather than building a parallel decoration API; keep a stable high-level `Editor` facade over it and let power users drop to the editor's native extension objects.
7. **Startup is a hard constraint**: everything loads before interaction, so the platform must offer deferral (deferred views) and the docs must demand registration-only `onload`s.
8. **Review ≠ sandbox**: the directory pipeline (automated scan + scorecard + policies) is governance, not isolation — and it demonstrably leaks malware. A permission tier, even coarse (files-only, no network), would be a genuinely novel improvement.
9. **State is boring JSON**: `data.json` per plugin, whole-file writes, defaults-merged; secrets separated into a vault-keyed store. No elaborate KV layer needed.
10. **Registry scale**: ~7.7k community plugins and a healthy but permission-less ecosystem — evidence that plugin volume follows developer ergonomics (TypeScript, hot reload, instant "folder + manifest" packaging) more than security guarantees.

---

## Sources

### Official Obsidian documentation (primary)

- Obsidian Developer Docs — Home: https://docs.obsidian.md/Home
- Anatomy of a plugin: https://docs.obsidian.md/Plugins/Getting+started/Anatomy+of+a+plugin
- Build a plugin: https://docs.obsidian.md/Plugins/Getting+started/Build+a+plugin
- Development workflow: https://docs.obsidian.md/Plugins/Getting+started/Development+workflow
- Mobile development: https://docs.obsidian.md/Plugins/Getting+started/Mobile+development
- Manage plugin lifecycle: https://docs.obsidian.md/Plugins/Guides/Manage+plugin+lifecycle
- Optimize plugin load time: https://docs.obsidian.md/Plugins/Guides/Optimize+plugin+load+time
- Defer views: https://docs.obsidian.md/Plugins/Guides/Defer+views
- Store secrets: https://docs.obsidian.md/Plugins/Guides/Store+secrets
- Support pop-out windows: https://docs.obsidian.md/Plugins/Guides/Support+pop-out+windows
- Events: https://docs.obsidian.md/Plugins/Events
- Vault: https://docs.obsidian.md/Plugins/Vault
- Editor: https://docs.obsidian.md/Plugins/Editor/Editor
- Editor extensions: https://docs.obsidian.md/Plugins/Editor/Editor+extensions
- Markdown post processing: https://docs.obsidian.md/Plugins/Editor/Markdown+post+processing
- View plugins: https://docs.obsidian.md/Plugins/Editor/View+plugins
- State fields: https://docs.obsidian.md/Plugins/Editor/State+fields
- State management: https://docs.obsidian.md/Plugins/Editor/State+management
- Decorations: https://docs.obsidian.md/Plugins/Editor/Decorations
- Viewport: https://docs.obsidian.md/Plugins/Editor/Viewport
- Communicating with editor extensions: https://docs.obsidian.md/Plugins/Editor/Communicating+with+editor+extensions
- User interface (index): https://docs.obsidian.md/Plugins/User+interface/About+user+interface
- Commands: https://docs.obsidian.md/Plugins/User+interface/Commands
- Views: https://docs.obsidian.md/Plugins/User+interface/Views
- Modals: https://docs.obsidian.md/Plugins/User+interface/Modals
- Context menus: https://docs.obsidian.md/Plugins/User+interface/Context+menus
- Ribbon actions: https://docs.obsidian.md/Plugins/User+interface/Ribbon+actions
- Status bar: https://docs.obsidian.md/Plugins/User+interface/Status+bar
- Settings: https://docs.obsidian.md/Plugins/User+interface/Settings
- HTML elements: https://docs.obsidian.md/Plugins/User+interface/HTML+elements
- Icons: https://docs.obsidian.md/Plugins/User+interface/Icons
- Workspace: https://docs.obsidian.md/Plugins/User+interface/Workspace
- Manifest reference: https://docs.obsidian.md/Reference/Manifest
- Submit your plugin: https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin
- Plugin guidelines: https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines
- Beta-testing plugins: https://docs.obsidian.md/Plugins/Releasing/Beta-testing+plugins
- Submission requirements for plugins: https://docs.obsidian.md/Community+directory/Submission+requirements+for+plugins
- Developer policies: https://docs.obsidian.md/Community+directory/Developer+policies
- Frequently asked questions: https://docs.obsidian.md/Community+directory/Frequently+asked+questions

### Obsidian Help (primary)

- Plugin security: https://obsidian.md/help/plugin-security
- Community plugins: https://obsidian.md/help/community-plugins
- How Obsidian stores data: https://obsidian.md/help/data-storage

### Source code / registries (primary)

- `obsidian.d.ts` (API typings, ~8.5k lines, 298 exported symbols): https://github.com/obsidianmd/obsidian-api/blob/master/obsidian.d.ts
- Community plugin registry (7,685 entries): https://github.com/obsidianmd/obsidian-releases/blob/master/community-plugins.json
- Sample plugin (manifest.json/versions.json/build): https://github.com/obsidianmd/obsidian-sample-plugin
- Developer docs source vault: https://github.com/obsidianmd/obsidian-developer-docs

### Forum threads

- Inter-plugin Communication (Expose API to Other Plugins): https://forum.obsidian.md/t/inter-plugin-communication-expose-api-to-other-plugins/23618
- API issues and suggestions: https://forum.obsidian.md/t/api-issues-and-suggestions/66054
- Can plugins use Web Worker?: https://forum.obsidian.md/t/can-plugins-use-web-worker/81040
- Lazy Plugin Loader ("Make your Obsidian start up super fast!"): https://forum.obsidian.md/t/new-plugin-make-your-obsidian-start-up-super-fast/87627
- Separate plugin data.json into settings and cache: https://forum.obsidian.md/t/separate-plugin-data-json-into-settings-and-cache-files/113285

### Secondary / community sources

- DeepWiki — obsidian-api (Plugin lifecycle, Settings and Data Storage): https://deepwiki.com/obsidianmd/obsidian-api/3.2-plugin-lifecycle, https://deepwiki.com/obsidianmd/obsidian-api/3.4-settings-and-data-storage
- DeepWiki — obsidian-developer-docs (Getting started, API reference): https://deepwiki.com/obsidianmd/obsidian-developer-docs/2.1-getting-started-with-plugin-development, https://deepwiki.com/obsidianmd/obsidian-developer-docs/4-api-reference
- BigGo — Obsidian's plugin security model faces community criticism: https://biggo.com/news/202509200713_Obsidian_Plugin_Security_Concerns (references obsidian.md/blog/less-is-safer)
- The Coders Blog — Obsidian Plugin Security: Trojan Deployment Risk (PHANTOMPULSE RAT, 2026): https://thecodersblog.com/obsidian-plugin-security-vulnerability-2026/
- Reddit — We need plugin sandboxing!: https://www.reddit.com/r/ObsidianMD/comments/15x8d9z/we_need_plugin_sandboxing/
- Reddit — Sandboxing Obsidian to protect from malicious plug-ins: https://www.reddit.com/r/ObsidianMD/comments/unbwdm/sandboxing_obsidian_to_protect_from_malicious/
- Hot-Reload dev plugin (pjeby): https://github.com/pjeby/hot-reload
- BRAT beta-testing plugin: https://github.com/TfTHacker/obsidian42-brat

> **Research note:** All web search providers (Google, DuckDuckGo, Startpage, Ecosia, Mojeek) were unavailable during this session (bot-detection on the shared egress IP), so findings were gathered by fetching primary sources directly: the official docs' publish-CDN markdown, Obsidian Help pages, `obsidian.d.ts`, the registry JSON, and Discourse thread API. Secondary sources cited above came from the initial successful search batch; their claims are marked as community-reported where not cross-confirmed by primary sources.
