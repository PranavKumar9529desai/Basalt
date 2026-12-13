# ADR-0121: Persist folder base customizations in WorkspaceDb

**Decision (TL;DR):** Keep `basalt-bases` as the query and rendering engine for `folder base`, but persist per-folder layout, sort, `folders_first`, and `manual_order` state in `WorkspaceDb` rather than auto-materializing `<folderName>.base` files inside vault folders.

**Date:** 2026-12-03
**Status:** Superseded by ADR-0138

**Superseded:** ADR-0138 replaces the `folder_base_state` persistence decision with machine-local `folder_view_state` in the decoupled `basalt-folder-view` crate; see [ADR-0138](0138-folder-view-decoupling.md).

## Context

A `folder base` (`folder://`) reuses the `basalt-bases` query, sort, and `Cards` / `List` / `Table` rendering stack to present a folder's immediate notes and subfolders. Persisting customizations—especially Basalt-specific `manual_order` sequences—by silently creating `<folderName>.base` files inside user vault folders would clutter vaults, collide with git/file explorers, introduce non-standard `.base` keys when a vault is opened in Obsidian, and require a separate special case for the vault root (`folder://`).

## Decision

`folder base` continues to run on the `basalt-bases` query and view pipeline, while per-folder state (`view_type`, `sort`, `folders_first`, and `manual_order` keyed by immediate child name) is stored in `WorkspaceDb` keyed by canonical folder path (including vault root). `.base` files are only written to the vault when the user explicitly creates or exports an Obsidian-compatible `base file`.

The rejected alternative was auto-materializing `<folderName>.base` on first customization and storing root state in `.basalt/root.base`. That approach polluted user folders and risked Obsidian `.base` incompatibility.

## Consequences

- Vault folders and the vault root remain clean and 100% compatible with Obsidian.
- Vault root (`folder://`) and subfolders share one uniform persistence path in `WorkspaceDb`, with `Reset to default` simply clearing the folder's entry.
- In-app folder/item renames and moves must update `WorkspaceDb` keys and child-name entries in place; missing entries are lazily pruned on read/write.
- Folder view customizations are workspace-local to the machine rather than synced through vault Markdown/YAML files.
