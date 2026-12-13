# ADR-0128: Session-Cached Bases Query Engine, Canonical Property Mutator, and Unified Card-Default Surface

**Decision (TL;DR):** Replace stateless full-vault per-page `run_base` scans, JS frontmatter string-splicing, and split `.base`/`folder://` toolbars with a `VaultSession`-owned staged `base query session` serving continuous viewport windows, a canonical Rust `base property mutator` (single + batch, all `PropertyType`s, key-scoped undo), and one unified Base surface defaulting to `cards` ("Card view") over declarative `base layout definition` adapters.

**Date:** 2026-12-07
**Status:** Proposed (unified-surface clause superseded by ADR-0138)

**Superseded in part:** Decision 3's unified Base surface — one `base leaf` serving both `.base` files and `folder://`, defaulting `folder://` to `cards` — is superseded by ADR-0138, which decouples `folder view` into its own crate, feature, and `folder` leaf. The query-session and property-mutator decisions are unaffected; see [ADR-0138](0138-folder-view-decoupling.md).

## Context

Basalt's initial Bases implementation combined three shallow seams that degraded both performance and UX:

1. **Stateless full-vault rescans + hard 200-row paging:** Every query, search keystroke, sort change, or page turn rebuilt full `PageRow`s for every note and asset in the vault and unconditionally called `vault.all_backlinks()`. The renderer fetched only `BASE_PAGE_SIZE = 200` rows behind manual `< >` pagination buttons in a bottom `BasesStatusBar` (which collided with the floating workspace status bar), while the table virtualizer's scroll container drifted into blank white space on scroll.
2. **Parallel JS frontmatter string-splitting:** Inline cell edits read whole Markdown notes into the renderer, ran a single-line string splitter (`features/bases/lib/frontmatter.ts`) that corrupted multi-line YAML lists (such as `tags:\n  - a\n  - b`), wrote bogus `file.tags:` keys, bypassed open dirty editor buffers, and could not execute atomic batch edits across selected notes.
3. **Divergent toolbars, incomplete config patching, and unbounded menus:** `BasesView` forked completely between `StandardBasesToolbar` (`.base`, defaulting to `table`) and `FolderToolbar` (`folder://`, defaulting to `cards` labeled `"Grid"`). `BaseConfigPatch` could not edit global filters (`All views`), change an existing view's layout type, edit `view.data` options (`rowHeight`, `cardSize`, `image*`, `columnSize`), manage formulas, or edit property display metadata. Unbounded `DropdownMenuContent` pickers lacked `collisionPadding` and height caps, stretching into viewport edges.

## Decision

1. **Staged, incremental `base query session` in `VaultSession` (no manual pagination):**
   - `basalt-bases` caches evaluated query state in a bounded per-session LRU keyed by `(source, view, source_hash, search, vault_graph_revision)` split into four stages: (1) incremental filter + formula evaluation (re-evaluating only changed files on `VaultChangeBatch`, computing `file.backlinks` lazily from the reverse graph only when referenced), (2) diacritic-insensitive in-base token search, (3) sort (empty values always last) + explicit `limit` + single-level grouping, and (4) viewport-window cell projection (`offset..offset+count`) plus formula-based summaries.
   - Expose all 14 Obsidian 1.15.0 `file.*` properties (`file.file`, `file.name`, `file.basename`, `file.fullname`, `file.path`, `file.folder`, `file.ext`, `file.ctime`, `file.mtime`, `file.size`, `file.links`, `file.backlinks`, `file.embeds`, `file.tags`) and a vault-wide property catalog (prioritizing current-view properties) so filters never hide available properties.
   - Retire manual `< >` paging and the redundant bottom `BasesStatusBar`; continuous virtualized scrolling requests viewport windows seamlessly, while honest `"Showing N of M"` counts stay in the top toolbar.

2. **Canonical Rust `base property mutator` for bi-directional editing:**
   - Delete `features/bases/lib/frontmatter.ts`. All Base cell edits, bulk multi-row edits, drag-to-group reassignments, and signposted drag-adoption mutations route through one Rust mutator built on `crates/basalt-parser/src/frontmatter.rs` and the `write choke point`.
   - Support all 7 `PropertyType`s (`Text`, `List`/Tags, `Number`, `Checkbox`, `Date`, `DateTime`, `Link`) with `set`, `delete` (`""`/`[]` removes the key), `list_add`, and `list_remove` across 1 or N notes atomically. Editing `file.tags` writes to frontmatter `tags` while leaving inline body `#tags` read-only.
   - Coordinate mutations with canonical document authority for open editor tabs, and track key-scoped undo/redo transactions (comparing only the mutated key(s) rather than whole-frontmatter JSON equality so unrelated concurrent edits never silently cancel undo).
   - **Amendment (2026-12-09, #336 tasks-as-rows):** the same single mutator now also owns task-row edits. `mutate_row_property` splits the `path#line` row id and, for task rows, rewrites the one checkbox line through the canonical `basalt-task` serializer (`TaskLineParts`/`build_task_line`), preserving every unnamed signifier; unsupported task-row properties fail with `ReadOnlyProperty` instead of silently writing shadowed frontmatter. This adds a `basalt-bases → basalt-task` crate dependency (acyclic: `basalt-task` depends only on `basalt-types`) and conforms to this section's one-mutator mandate rather than forking a second editor.

3. **Unified Base surface, Card view default, and declarative layout/picker seams:**
   - Default all newly created `.base` files and virtual `folder://` views to `cards` ("Card view"), keeping `folder base` as a thin source adapter preserving `ADR-0121` (`WorkspaceDb` persistence) and `ADR-0124` (pointer DnD, breadcrumbs, subfolders) while unifying toolbar controls (View Switcher → `Configure view`, `All views`/`This view` nested Filter builder, Properties picker with `Add formula`/`Hide all`, full-width Search bar below the toolbar).
   - Extend `BaseConfigPatch` (`ADR-0131`) to cover global filters, layout type switching, `view.data` options, formulas, property config, and view duplication/reordering, returning the updated initial window in the same IPC round-trip.
   - Register layouts (`cards`, `table`, `list`, and Phase 2 `kanban`) via declarative `base layout definition` adapters (`getViewOptions()` + renderer), and keep `(source, thisPath, saveTarget)` on the Base module interface so Markdown embeds (`![[...base]]` / ```` ```base ````) plug in cleanly in Phase 2.
   - Fix `collisionPadding` and bounded height defaults in `packages/ui` positioning primitives and introduce one shared `searchable picker` module used across all Base menus and workspace pickers.

## Rejected Alternatives

- **Keep stateless per-page `run_base` and raise `BASE_PAGE_SIZE`:** Fails at 25k+ notes because every scroll/search/edit still rebuilds all `PageRow`s and serializes thousands of cells across IPC.
- **Replicate Obsidian's JS main-thread query queue and whole-frontmatter JSON undo:** Causes main-thread stalls on large vaults (`getAllPropertyInfos`, `resolvedLinks` scans) and silently drops undo whenever an unrelated frontmatter key changes.
- **Keep `FolderToolbar` and `StandardBasesToolbar` separate:** Perpetuates two divergent UI surfaces and locks `folder://` views out of Filters, Properties, Grouping, and layout configuration.

## Consequences

- `basalt-bases` becomes stateful per `VaultSession` (bounded LRU, dropped automatically on generation swap) rather than a pure stateless function per IPC call; the pure evaluation core remains directly unit-testable behind the session adapter.
- New `.base` files default to `type: cards`, matching Basalt's visual Card view while remaining 100% valid Obsidian `.base` YAML.
- `BasesStatusBar` and `features/bases/lib/frontmatter.ts` are deleted in the implementation change (no legacy fallback paths).
- Interactive editing (single-cell, Excel-style Table range copy/paste/clear, multi-select bulk bar, drag-to-group, and Phase 2 Kanban/Embeds) shares one Rust mutation and undo contract.
