# Vault entry capabilities and unified candidate seam

- Status: proposed
- Extends: [ADR-0062](../ui-layout/0062-navigation-surfaces.md), [ADR-0084](../ui-layout/0084-asset-formats.md)

Vault surfaces previously diverged on which files exist: the file tree merged `vault.notes()` with `vault.asset_index`, while the suggest index only read `vault.notes()` and keyed its cache on `note_revision` alone—making base files (`.base`), PDFs, Office documents, and plugin-registered leaves invisible to Quick Switcher. We unify built-in format and leaf capabilities into one `vault format table` in `basalt-types` (generating the TypeScript leaf-extension and format mirrors) and place a single candidate-query and composite-revision seam on `Vault`, while keeping `DocumentKind` strictly for content-classified notes in the graph and syncing runtime plugin leaf extensions from the renderer to the core process on registration.

## Considered Options

- **Add `Base` (and future leaves) to `DocumentKind`**: rejected because `DocumentKind` models content-classified notes in the vault graph and full-text index; forcing non-note assets into it would either pull `.base` files into the graph/Tantivy or require special-case branches across every graph and search consumer.
- **Pass plugin extensions on every `suggestFiles` query**: rejected because it leaks plugin awareness into all five `suggestFiles` callers and breaks simple revision-keyed caching on the suggest index.

## Consequences

- `Vault` keeps `arena` (graph notes) and `asset_index` (non-graph files) separate internally for memory and speed, but callers query by intent (`OpenFile`, `InsertLink`, `Tree`, `FullTextSearch`) rather than stitching storage buckets themselves.
- The suggest index cache keys on a composite vault revision (notes + assets + registered plugin extensions), preventing stale results when `.base`, PDF, or plugin leaf files change.
- `Suggestion` carries optional `leafKind` from vault metadata so renamed marker-notes (Kanban, Calendar, Drawing) render the right `LeafIcon` in Quick Switcher without extra IPC.
- Manual Rust↔TypeScript leaf-extension mirrors are deleted in favour of codegen from the single table, guarded by a contract test asserting every registered leaf extension appears in Quick Switcher.
