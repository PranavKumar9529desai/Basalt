# Plugin UI contributions

> **Amended (Stage 4, [ADR-0149](../foundations/0149-imperative-host-vault-runtime-app-api.md), [ADR-0150](../foundations/0150-feature-runtime-and-package-purity.md), [ADR-0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md)):**
> transient plugin UI state is a per-vault `SignalStore` from
> `createPluginsStore` (`features/plugins/store.ts`), not Zustand
> `usePluginsStore`. `shared/session/pluginBridge.ts` (pure TS, no `.tsx`)
> applies contributions through `ContributionHost` and registers native
> `BasaltView` descriptors on `app.views`; modal/prompt/notice UI is imperative
> DOM in `app-shell/pluginOverlays.ts` over `OverlayHost`/`NoticeService`
> (`features/plugins/components/*.native.ts`), and React plugin views are gone
> (`shared/components/PluginLeafHost.ts`, `PluginIframeLeaf.ts`). The single
> audited widget sink, sandboxed iframe contract, dynamic leaf/extension
> registries, and invariants below stand.

- Status: accepted
- Absorbs: ADR-048, ADR-049, ADR-050, ADR-100

Plugin contributions split by operational nature: heavy executable code goes into registries, transient UI state goes into one Zustand store, and rendered content crosses a single audited sink. WASM guests cannot touch the DOM; everything they contribute is a declarative spec the host reconstructs or a sandboxed iframe the host mounts.

## 1. Code registries vs reactive store slices

`app.views` (`ViewRegistry`) and `commandService` are hub registries mapping an id to executable JS/React components or callbacks, evaluated at registration time. Ribbon items, status-bar widgets and modals are fast-updating transient data held as Zustand slices in `usePluginsStore`, with instant React reactivity. No separate `RibbonRegistry`/`StatusBarRegistry`/`ModalRegistry` classes — that would be shallow abstraction sprawl with duplicate `Map` wrappers.

## 2. Shared orchestrator and event broker

`shared/session/pluginBridge.tsx` (`startPluginBridge`) owns all cross-feature wiring between `features/plugins`, the `App` hub's `app.views`/`app.commands` and `commandService`:

- On boot or vault switch it loads the `list_plugins()` snapshot and applies contributions through `ContributionHost` (declared commands, dock views and dynamic leaves registered on `app.views`) before layout rendering.
- It subscribes once to host IPC (`plugin://notice`, `plugin://registry/*`, `plugin://modal`, `plugin://event`, `plugin://editor/extension`) and routes payloads to registries, the event bus or transient store slices.
- Disabling/uninstalling a plugin unregisters its commands, views, ribbon icons, status widgets and CM6 compartment specs in one unified pass.

`pluginEventBus` is a typed in-memory emitter; `AppEventsPort` emits `plugin://event` over host IPC and the bridge dispatches into it. Webview→host core events (`workspace:active-note-changed`, `workspace:note-saved`, `editor:selection-changed`) invoke `dispatch_plugin_event`, routing to `PluginHost::dispatch_event` on a blocking task. Concrete ports: `AppMetadataPort` backed by `basalt_vault::Vault` (frontmatter, tags, backlinks, outgoing links from the in-memory snapshot) and `AppSearchPort` backed by `basalt_search::SearchState` (Tantivy BM25 ranked snippets); `vault`, `metadata`, `search`, `storage`, `net`, `events` and `ui` all have real adapters, no `Noop` stubs.

**Invariants:** the host enforces event namespacing — core namespaces (`vault:`, `workspace:`, `tabs:`, `settings:`) may be subscribed to but never emitted under; a plugin must emit under its own id prefix. Subscriptions live in the plugin's lifecycle record and are dropped on deinit; no persistence, no replay. Late events are never delivered after deinit.

## 3. Plugin widget content contract

A plugin's contribution to a note is a pure function of (fence body, declared settings) → sanitized DOM plus a declared height. `ExtensionSpec = KeymapSpec | PluginBlockWidgetSpec`: **`keymap`** maps a key to a command id dispatched through `commandService` (no editor code, no DOM); **`block-widget`** claims a fence info token and supplies a sanitized template.

**Invariants:**
- The only two extension kinds are `keymap` and `block-widget`. `decoration`, `state-field` and `view-plugin` are deleted as a capability reduction, not a temporary fix — the widget kernel is the single audited sink for rendered content.
- The host chooses the element. A spec's `tag` is a **fence info token**, not a DOM tag; `{{body}}` receives escaped source; template HTML is sanitized at mount time, never during the build. Note content cannot inject markup.
- Reserved tags `dql`, `tasks`, `mermaid`, `math`, `html` are refused for plugin specs at parse time, case-insensitively after trimming; one shared constant drives parse, build and the factory. First-party renderers can never be shadowed, and arbitration is by rule, not plugin load order (§3).
- `parsePluginExtension` validates shape per kind and returns `null` for anything else with one `console.warn` naming the offending kind and the supported set — unknown kinds fail loudly to the author and harmlessly to the editor. `buildPluginExtensions` may return fewer extensions than the spec list implies; that is intended.
- No plugin lifecycle, state or data in this horizon: no `onMount`/`onData` hooks, no state across rebuilds, no data requests, no WIT capability for host→guest callbacks. Any future callback must also keep a widget re-derivable from (block text, spec) alone.
- `extension-spec` is `{kind: string, json-payload: string}` so no WIT change was needed; a future kind must be added to both the renderer allowlist and this ADR — the renderer allowlist is the real contract. Deferred: declared height and host-executed data queries.

## 4. Dynamic leaf types

`LeafKind` is an open wire type: built-ins (`markdown`, `drawing`, `canvas`, `kanban`) keep static constants and lowercase JSON serialization; custom strings deserialize to `LeafKind::Custom(String)` without crashing metadata indexing or graph cache snapshots. `ui::register-leaf(leaf-type, name, extensions, icon)` is the canonical contract.

**Invariants:**
- The host records `registered_leaves` in the plugin's `PluginRecord`, dispatches `plugin://registry/leaf` with `{ plugin_id, leaf_type, name, extensions, icon }`, and includes `leaves: Vec<PluginLeafSpec>` in `PluginSnapshot` so warm loads and vault switches register leaves before tabs render.
- Disabling/deinitializing a plugin unregisters its leaves and extension associations in one pass. Built-in leaves are backward compatible and work identically.
- Dynamic plugin leaves register as `ViewDescriptor`s on the hub's `app.views` `ViewRegistry` (ADR-0139 §2.3); `extensions` match by longest suffix. `PluginLeafHost` is the standard container: it fetches content via `vault.read-note`/`read_binary_file`, emits `${pluginId}:leaf-mounted` and `${pluginId}:leaf-data`, listens for save/dirty events and embeds reload/split/close controls. First-class JS/React modules register directly with `app.views.register(...)`.
- `ui::open-leaf` is ownership-gated (added in the 0.2.0 world bump): a plugin may open only leaves it registered itself.

## 5. Declarative CM6 extension reconstructor

The webview compiles declarative specs into native CM6 `Extension`s in `packages/editor/src/plugin-runtime.ts`; a dedicated `pluginExtensionsCompartment` reconfigures on spec change by dispatching dynamic updates without restarting editor state. No guest code runs in the editor thread; malformed specs fail harmlessly. The mediated kind set is defined by §3, not by the reconstructor — arbitrary spec-driven DOM and document-wide decoration providers were removed as a capability reduction.

For `block-widget`, a plugin claims a **free fence info token** and the existing block-widget kernel renders it — no grammar, WIT or fence-tag change:

- The spec's `tag` must equal the first info token of the opening fence on a plain `FencedCode` node, parsed in one synchronous pass inside the widget tree walk, never async IPC. Comparison is lowercased; built-in tags claim their typed nodes before `FencedCode` and cannot be hijacked.
- The renderer contract is at most a `className` scoping class and an optional sanitized HTML `template` with a `{{body}}` placeholder. The host renders the escaped raw block body into the template, then runs the assembled HTML through `sanitizeHtml` before insertion.
- Empty/malformed payloads or mismatched tags return `null` and fall through to the plain code block. Live mode renders the widget only while the caret is outside the block; clicking moves the caret inside and reveals the raw fenced source. Diffs go through the block-widget kernel and per-surface `renderModeFacet`, so widgets work on open editors immediately.
- Deferred without a spec change: live event-driven widget updates, per-plugin host renderer components by widget id, and iframe-in-block surfaces using the `PluginLeafHost` container as an embed target (§5).

## 6. Sandboxed iframe leaf UI

A plugin ships real leaf pixels as a self-contained `ui/` bundle — `index.html` entry, single inlined `dist/index.html` (JS + CSS, zero sibling assets), no imports from `apps/` or `packages/`, no remote resources, snapshot JSON as the only data channel, and the vault file as source of truth. Install syncs `ui/dist/` to `<vault>/.basalt/plugins/<id>/ui/`. A plugin without `ui/` renders in the generic JSON host, unchanged.

**Invariants:**
- Discovery sets `ui_dir` on the leaf record when `<plugin_dir>/ui/index.html` exists; the app adapter resolves the path against the vault root and forwards it over `plugin://registry/leaf`. `registerLeafOnce` mounts `PluginIframeLeaf` when `ui_dir` is present, `PluginLeafHost` otherwise; disable/uninstall disposal is unchanged.
- The frame carries exactly `sandbox="allow-scripts"`. Without `allow-same-origin` it gets an opaque origin and cannot read host DOM, reach `window.basalt`, submit forms, open popups or navigate the top frame. The only host-facing channel is `postMessage`: inbound messages are validated by `event.source === frame.contentWindow` and by shape; outbound posts use `targetOrigin: "*"` because the document has no stable origin.
- `convertFileSrc` is a renderer-side URL builder producing `asset://localhost/<encoded-path>`; the host registers the scheme before `app.whenReady()` via `protocol.handle('asset', …)` and serves through `net.fetch(pathToFileURL(...))`. An absolute path is served as given; a relative path resolves against the active vault root. No dev server, no localhost port, no extra IPC. `bypassCSP` is dropped; `asset:` is enumerated in the app CSP (`img-src`, `media-src`, `frame-src`).
- The host injects **no** document CSP into the bundle. The sandbox bounds host access, not network egress — a bundle can `fetch()` a remote origin and exfiltrate snapshot payloads, so bundles remain supply-chain code and must be reviewed. An `html` vault file never resolves to `asset://`; executed documents use `widget://` with opaque ids and a response CSP. Plugin `ui/` bundles are installed code outside the vault and keep the leaf path unchanged.
- Bridge messages: host→iframe `{ kind: "basalt:event", name, payload }` per snapshot on the three leaf channels and `{ kind: "basalt:theme", theme }` on theme change; iframe→host `{ kind: "basalt:ready" }` on boot and `{ kind: "basalt:emit", name, payload }` for guest-bound ops forwarded through `dispatch_plugin_event`. No new IPC and no WIT change.
- One iframe per open leaf; lazy mount only when the leaf opens keeps boot/TTI untouched.
