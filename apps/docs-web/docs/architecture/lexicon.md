---
sidebar_position: 3
---

# Workbench Lexicon

The canonical vocabulary is [`GLOSSARY.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/GLOSSARY.md). This page
is only a quick orientation to the workspace terms.

| Term | Meaning | Current code |
| --- | --- | --- |
| **view** | A registered surface — one `ViewDescriptor` on `app.views`; a leaf renders a view in any pane/sidedock. | `app.views`, `ViewDescriptor`, `packages/views/src/types/descriptor.ts` |
| **leaf** | A `WorkspaceLeaf`: tab header + content container (`contentEl`) rendering one view; owns its view type, state, pin and history. | `features/workspace/core/WorkspaceLeaf.ts` |
| **pane** | A `WorkspaceTabs` container holding an ordered set of leaves in the layout tree. | `WorkspaceTabs` |
| **tab strip** | The header inside a pane holding tab headers; supports overflow menu and windowed stack tabs. | `WorkspaceTabs` |
| **sidedock** | A `WorkspaceSidedock`: collapsible left/right vertical split host; itself a recursive layout tree. | `WorkspaceSidedock` |
| **ribbon** | The far-left quick-access bar; its sidedock toggles are also drop targets for collapsed docks. | `WorkspaceRibbon` |
| **active note** | The note in the most recently focused navigation leaf (`Workspace.mostRecentNavigationLeaf`); tool views never become the active note. | `Workspace` / `app.workspace` |
| **workspace snapshot** | The versioned v4 layout persisted in `WorkspaceDb`; one-way v3→v4 migration on boot. | `features/workspace/persistence/schema.ts` |

## Plugin terms

Plugins are WebAssembly components under `.basalt/plugins/<id>/`, using the WIT
contract in `apps/plugins/sdk/wit/plugin.wit` (single source for host + SDK).
Host capabilities are declared in the plugin manifest and enforced by the
wasmtime host in `apps/plugins/host`; app-facing port implementations live in
`crates/basalt-napi/src/core/plugins/ports/`. See
[`ARCHITECTURE.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md) §8 and the plugin READMEs for
current details.

## Benchmark terms

A **surface** is a measurable entry (modal, view, leaf or direct function);
a **tier** is a vault scale (e.g. 25k notes); a **phase** is one measured step;
a **rep** is one repetition. Benchmark rules and commands live in
`docs/conventions/performance-work.md` and `scripts/bench/README.md`.
