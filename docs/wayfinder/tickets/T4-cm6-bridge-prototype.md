---
id: T4
type: prototype
status: closed
assignee: pranav
blocked_by:
created: 2026-09-16
map: ../plugin-system-map.md
---

# T4 — CM6 editor bridge: prototype the declarative spec

## Question

Validate the declarative CM6 bridge (ADR-054): can the fixed spec kinds (`decoration`, `keymap`, `state-field`, `view-plugin`) express what real plugins need, and does spec→Extension reconstruction stay cheap (<16ms)?

Build a throwaway prototype:

1. A JSON spec schema for the four kinds.
2. A constructor that turns specs into real CM6 Extensions in `packages/editor` (existing extension sets: `createEditorExtensions`, `previewExtensions`, `readingExtensions`).
3. Three sample specs shaped like real plugin needs — a Dataview-style inline query result (decoration + state-field), a callout tint (decoration), a vim-style keymap (keymap).

Measure construction against the 16ms frame budget.

**Resolve:** which kinds survive, what the schema looks like, how the bridge threads through the editor Compartments (ADR-029).

## Resolution

All four kinds validated — each produces a real CM6 Extension, construction
is well under 16ms (sub-ms for 3 plugin bundles, 186ms wall in jsdom including
DOM setup). The prototype lives at `packages/editor/src/prototypes/plugin-bridge.ts`
with a 6-test suite in `tests/api/plugin-bridge.test.ts`.

**Schema** (`ExtensionSpec` discriminated union on `kind`):

- `decoration` — CSS class on ranges, or a widget at a point range. Read via
  `pluginDecorationSpecsFacet` (facet-fed compute, same pattern as ADR-022's
  block-widget kernel — single-pass decoration).
- `keymap` — key→command bindings, returns true (host calls `commandService.execute`).
- `state-field` — optional line-decorations via regex; the host scans doc lines
  and produces a `Decoration.line()` set. No pure state-field (value storage
  only) in v0.1.0.
- `view-plugin` — event hooks (`create`/`update`/`destroy`), dispatched to the
  plugin's WASM via tokio message-passing.

**Compartment integration (ADR-029):** decoration specs provide their own
`EditorView.decorations.compute` extensions — they slot into the mode
compartment naturally. The host calls `view.dispatch({ effects: compartment.reconfigure([...existing, ...pluginExts]) })`
to hot-load/unload plugins without remounting the editor.

**Surviving schema** (`PluginExtensionSpecs`): `{ pluginId, extensions: ExtensionSpec[] }`.
This is the JSON a WASM plugin's `init()` would write to linear memory;
the host reads it and calls `buildPluginExtensions()`.

## Context pointer

CM6 bridge validated: four spec kinds (decoration/keymap/state-field/view-plugin),
sub-ms construction, compartment-compatible. Prototype in `packages/editor/src/prototypes/plugin-bridge.ts`.
