# ADR-0135: Row-Source Property Catalog Owned by the Rust Bases Core

**Decision (TL;DR):** One property catalog module in `basalt-bases` is the single authority for every base property available per row source — descriptors (label, kind, picker group, icon key, editability, identity role), default column orders, and persisted-order resolution. The base result carries the catalog to the renderer; the renderer consumes it and keeps no parallel property table.

**Date:** 2026-12-10
**Status:** Proposed

## Context

Tasks-as-rows (#336) made a tasks base viewable and editable, but only for hand-authored base files: column derivation truncated a view without an explicit order to the `file.name` anchor, the row-source switch patched only `source:`, and the Properties picker had no task-field labels, grouping, or unconditional catalog. A user creating a base in the UI and switching to tasks got one repeated File name column with no UI-only way to add task columns; everything task-related required editing the base file's YAML by hand. The same knowledge (built-in file properties, task keys, mutator read-only keys, labels) was already copied across Rust column inference, the mutator, and a TypeScript builtin table, and every layout renderer hard-coded `file.name` as the row title.

## Decision

1. **One catalog module, small interface.** `basalt-bases` gains a catalog module: given a row source and the discovered property keys, it returns ordered descriptors; given a row source and a persisted column order, it returns the resolved order. Everything else — query column derivation, config seeding, the wire payload, and all pickers — consumes these two operations. Descriptor editability is derived from the same internal-key truth the base property mutator enforces, so the picker can never offer an editable column the mutator will refuse (inline task fields are read-only until the mutator gains a generic inline-field write; `fullyCompleted` is read-only because its value is derived from subtasks).

2. **Defaults are resolved, not guessed per caller.** Absent order resolves to the row-source defaults at query time (task text, status, due, priority, file name last for tasks; file name only for files) with no file rewrite, which also fixes legacy no-order bases on open. An explicit empty order means zero columns; a customised order is preserved verbatim. Each view may override `row source` (falling back to the top-level `source` when unset); switching a view's `row source` runs one catalog transition that smart-seeds `order` (seeding Tasks defaults when a Files view carries no task column, and stripping strict task-only columns when switching back to Files) and prunes source-incompatible `sort`, `groupBy`/`groupOrder`, and `summaries` entries — inside the Rust config patch, never in the renderer.

3. **Renderer is a thin consumer.** The base result carries the descriptors and the identity property. The renderer's parallel built-in property table is deleted; TypeScript keeps only glyph lookup by icon key and a humanisation fallback. Layouts title rows by the identity property carried on the result instead of hard-coding `file.name`, and opening a task row lands on its task line in every layout.

## Rejected Alternatives

- **Bandage in the renderer:** add task labels to the TypeScript table, tweak the truncation, and seed columns from the Configure-view popover. Four copies of the same knowledge keep drifting; the next row source repeats the defect.
- **Split ownership (Rust defaults, TS labels):** drift by construction — the current disease, kept.
- **Seed-only fix:** write defaults on switch but never resolve at read time. Existing no-order tasks bases stay broken until re-saved, and every consumer must re-decide what "no order" means.

## Consequences

Labels and grouping now live in Rust, which is mildly inconvenient for renderer-only tweaks but buys one testable interface: catalog construction and order resolution are unit-tested directly, and the editability invariant (catalog vs mutator) is asserted in one place. Adding a future row source means new descriptors plus a row producer — pickers and layouts need no changes.
