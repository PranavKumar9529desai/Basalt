# Native Features ADRs

| ADR | Decision |
| --- | --- |
| [0008](0008-instant-note-creation.md) | Notes are created instantly with generated names; folders keep the inline-name input |
| [0020](0020-dql-engine.md) | Rust DQL engine: written-order commands, full expression grammar, groups/FLATTEN, push-down + top-K execution |
| [0040](0040-task-management.md) | Native Tasks-compatible signifiers, scanner, task query blocks, urgency and commands |
| [0042](0042-kanban.md) | Byte-identical Obsidian kanban board leaf backed by basalt-kanban |
| [0051](0051-calendar.md) | Calendar is a core marker + ICS-fence markdown leaf, not an .ics plugin — amended by [0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md) (native `@fullcalendar/core`) |
| [0121](0121-folder-base-workspacedb-persistence.md) | Superseded by ADR-0138: Folder base customizations and manual order persist in WorkspaceDb, not auto-written `.base` files |
| [0124](0124-folder-base-architecture-and-dnd.md) | Amended by ADR-0138: Folder base reuses `basalt-bases`/`BasesView` with tab-scoped history and pointer zone DnD (`move_paths` vs `manual` reorder) |
| [0128](0128-bases-cached-query-and-unified-surface.md) | Proposed: `VaultSession` staged `base query session` + viewport windowing, canonical Rust `base property mutator`, and unified Card-default Base surface (unified-surface clause superseded by ADR-0138) |
| [0131](0131-rust-owned-base-config-patches.md) | Base view edits are Rust-owned typed patches; the renderer never writes YAML |
| [0135](0135-row-source-property-catalog.md) | Proposed: Rust-owned property catalog per row source — descriptors, default-order resolution, and seeding in one module; renderer consumes it |
| [0138](0138-folder-view-decoupling.md) | Folder view decoupled from Bases into peer crate/feature (`folder` leaf) with machine-local `folder_view_state`; supersedes ADR-0121, amends ADR-0124, supersedes ADR-0128 unified-surface clause |
