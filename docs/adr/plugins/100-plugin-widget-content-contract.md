# ADR-100: Plugin Widget Content Contract — Data In, Sanitized DOM Out

**Decision (TL;DR):** A plugin's contribution to a note is a pure function of (fence body, declared settings) → sanitized DOM plus a declared height. The host chooses the element, the plugin never ships code or a tag, and the only two extension kinds that exist are `keymap` and `block-widget`.

## Status

Accepted (2026-11-11). Amends ADR-046 (§CM6 extension bridge) and ADR-048 §5.

## Context

Plugins are WebAssembly guests that cannot touch the DOM; they emit JSON specs that the host reconstructs into CodeMirror extensions (`ceditor::register-extension`, `apps/plugins/sdk/wit/plugin.wit:65-80`). The wiring made three kinds reachable that should not have existed:

1. **`decoration`** built `document.createElement(spec.tag)` and set `el.innerHTML = spec.html` from an unvalidated JSON payload (`plugin-runtime.ts`, pre-change). That is an arbitrary element tag — including `iframe` — plus arbitrary HTML in every note: the WASM sandbox gave its capability back through one door. It was also a **second decoration pipeline**: its own `EditorView.decorations.compute` provider beside the fused window-scoped walk, outside the O(window) gate and invisible to `rebuildStats`.
2. **`state-field`** ran `for (let i = 1; i <= doc.lines; i++)` inside `EditorView.decorations.compute` on every transaction — O(document) per keystroke, attributable to a plugin, again outside the window gate. Direct ADR-085 violation.
3. **`view-plugin`** reconstructed a class whose `constructor`, `update` and `destroy` were all empty: a capability that did nothing while the type advertised it.

`parsePluginExtension` spread the parsed payload into a typed object (`{kind, ...parsed}`), so nothing validated shape, tag or payload.

Meanwhile the sanctioned path — a fence tag rendered by the block-widget kernel — already existed and is what first-party widgets use.

## Decision

### 1. Two kinds, both mediated

`ExtensionSpec = KeymapSpec | PluginBlockWidgetSpec`.

- **`keymap`** maps a key to a command id, dispatched through `commandService`. No editor code, no DOM.
- **`block-widget`** claims a fence info token and supplies a sanitized template.

Deleted: `decoration`, `state-field`, `view-plugin`. Their removal is a capability reduction, not a temporary fix — a plugin's only route to rendered content in a note is the widget kernel, which is the single audited sink.

### 2. The host chooses the element

A spec supplies `{tag, className?, template?}` where `tag` is a **fence info token**, not a DOM tag. The host decides the element. `{{body}}` receives escaped source; template HTML is sanitized before it reaches the DOM, at mount time (ADR-085 §5), never during the build.

### 3. Reserved tags

`dql`, `tasks`, `mermaid`, `math`, `html` are refused for plugin specs at parse time, case-insensitively after trimming. First-party renderers can therefore never be shadowed, and arbitration between first-party and plugin is decided by rule rather than by plugin load order.

### 4. Unknown kinds fail loudly and harmlessly

`parsePluginExtension` validates shape per kind (keymap bindings must be `{key, command}` strings; block-widget requires a non-empty unreserved tag; `className`/`template` must be strings when present) and returns `null` for anything else, emitting one `console.warn` that names the offending kind and the supported set. A plugin author sees why their contribution vanished; the editor is unaffected.

### 5. No plugin lifecycle, state, or data in this horizon

A plugin widget may not register `onMount`/`onData` hooks, hold state across rebuilds, or issue data requests. There is no WIT capability for host→guest callbacks, and a callback-shaped extension would require a versioned contract plus a new capability token. Should that arrive, it must also satisfy ADR-098's rule: a widget is re-derivable from (block text, spec) alone.

## Consequences

- The webview code-execution path through a plugin spec is gone; ADR-019's "every sink is sanitized" claim becomes true again.
- ADR-012's single-pass invariant is restored: no plugin-controlled decoration provider exists outside the walk.
- `buildPluginExtensions` may now return fewer extensions than the spec list implies. That is intended and observable via the warn.
- No WIT change was required, because `extension-spec` is `{kind: string, json-payload: string}`. A future kind must be added to both the renderer allowlist and this ADR; the stringly-typed record is why the renderer allowlist is the real contract.
- Deferred: declared height for plugin widgets, and host-executed data queries. Both need the WIT bump described in §5 and are not implemented.
