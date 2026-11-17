# Tag ADRs

| ADR | Decision |
|---|---|
| [108](108-tag-identity-and-canonical-key.md) | Tag identity: `basalt-types::tag` owns the charset; `TagKey` is NFC-normalized, lowercase identity; a path is a view over the key |
| [109](109-tag-query-grammar-and-index-schema.md) | One `tag:` operator with subtree/descendants/leaf patterns; four index fields replace the single split-by-punctuation field |
| [110](110-tag-records-in-workspace-db.md) | Per-tag records (color, display, description, pin) live in `WorkspaceDb` schema v4 as one row per canonical key, patched field by field |
| [111](111-derived-tag-index-and-counts.md) | Derived `TagIndex` in the vault: direct/subtree counts and a tag→note map, rebuilt from metadata and never persisted |
| [112](112-previewed-tag-rename-and-undo.md) | Rename previews note/subtag counts from the tag index; one bounded in-memory snapshot restores the previous bytes once |
| [113](113-tag-browsing-untagged-and-hygiene.md) | The pane gains a notes scope, an Untagged row, and one hygiene line, all served by the derived tag index |
