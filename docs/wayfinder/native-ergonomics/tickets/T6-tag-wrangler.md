# T6: Tag Wrangler Vault-wide Tag Rename and Merge

- **Type**: task
- **Status**: closed
- **Blocked by**: none

## Question

Rename or merge a tag across all vault notes including frontmatter tags and nested tags, with clash confirmation.

## Context

Source: tag-wrangler by pjeby (1,124,056 downloads, 5 JS files). Inspected src/plugin.js (context menu on tag pane, createTagPage openTagPage), src/renaming.js (renameTag: promptForNewName, Replacement oldTag newTag, willMergeTags longest-clash-first, findTargets, progress bar), src/Tag.js (canonical form, hierarchical slash tags), src/File.js (frontmatter tag plus inline tag replacement).

Basalt has TagsView side-dock and Tantivy tag index in crates/basalt-search. No rename path exists.

## Deliverable

- Context menu on TagsView: Rename Tag and Delete Tag.
- Rust IPC command tag_rename scanning indexed notes, replacing inline hashtag plus frontmatter tag entries, atomic per-file write with rollback on failure.
- Clash rule mirrors willMergeTags: renaming onto an existing tag requires explicit merge confirmation.
- Characterization test: rename updates inline plus frontmatter, nested child tags follow parent rename, merge requires confirmation.

## Resolution

Implemented `tag_rename` and `tag_delete` IPC commands in `apps/tauri/src-tauri/src/commands/notes/mod.rs` following the write choke-point contract (self-write markers, upsert, rollback on failure). TagsView context menu provides inline rename input and delete confirmation with clash-merge ConfirmDialog. 5 Rust tag_wrangler tests + 3 TagsView characterization tests pass.
