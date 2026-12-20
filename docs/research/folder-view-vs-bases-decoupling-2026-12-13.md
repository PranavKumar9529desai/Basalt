# Folder View vs Bases: Decoupling Brief

**Date:** 2026-12-13
**Status:** Research / design input. This is **not** an accepted ADR and no architecture below is approved.
**Owner:** Pranav
**Audience:** the next design or implementation agent picking this up
**Related:** ADR-0121 (folder state in WorkspaceDb), ADR-0124 (folder base architecture + DnD), ADR-0128 (unified Bases surface, **Proposed**), ADR-0131 (typed Base config patches), ADR-0062 (navigation surfaces), ADR-0043 (workspace layout), ADR-0125 (unified card preview), ADR-0134 (document preview pipeline)
**Provenance:** compiled from Pranav's direction plus three read-only code scouts (UI coupling, persistence, quiet.md comparison) on 2026-12-13. Load-bearing claims were re-verified against HEAD by the main agent.

---

## 0. How to use this document

This document mixes four kinds of material. Do not collapse them:

| Kind | Where | How to treat it |
|---|---|---|
| **Verified code facts** | §3, §12 | Trust the paths/symbols, re-verify line numbers at HEAD. |
| **Pranav's product intent and opinions** | §2 | Product direction. Preserve it; do not "correct" it into a Bases feature. |
| **Conceptual model** | §5 | The recommended frame for the discussion. Challenge it, but answer it explicitly. |
| **Recommendation and options** | §7–§9 | Proposal, not decision. The open decisions are in §11. |

If you are an agent: **read §2–§5 before proposing code.** Do not start by hiding toolbar controls. That is the bandage this document exists to avoid.

---

## 1. Executive summary

The folder view and Bases are coupled at the **controller, toolbar, and configuration-model layer**, not at the storage layer.

- Folder customizations already persist in `WorkspaceDb`, not in `.base` files (ADR-0121). Opening, sorting, or manually reordering a virtual folder does **not** create or mutate `<folder>.base`.
- The extra chrome in the screenshot — `Default view`, Filter, Sort, Group, Properties — comes from ADR-0128's "unified Base surface" and commit `f7f090d91`, which deleted the separate `FolderToolbar` and made folders use the Base toolbar and Base controller.
- That merge is only half-implemented at the data layer: the full Base-shaped folder state (`FolderBaseViewState`) is dead code. On a virtual folder, Filter / Group / Properties / column reorder call a `.base`-only backend path and are rejected. The UI is promising configuration the folder backend does not support.
- The conceptual error is sharing the **model** because the **pixels** are shared. The card renderer, preview registry, DnD geometry, and selection primitives are good to share. The Base document model, toolbar, and config patch channel are not.

**Recommended model:** one navigation model (tabs), two content surfaces (folder view and Base), one shared presentation kit.

- `folder://` becomes its own `folder` view type, still inside a tab.
- Folder view owns folder-native state: layout (`cards`/`list`), sort (name/modified/created/kind/manual), folders-first, manual order.
- Base owns `.base` document state: views, filters, formulas, properties, groups, summaries, table/kanban.
- The card/preview kit is shared by both, with a neutral presentation item type.
- Folder view never auto-adopts `<folder>.base`; export is explicit.
- Manual order is folder-only and never written into `.base`.

This is **more** Obsidian-compatible than the current merge, because it keeps non-standard state out of the vault and stops read-time `.base` rewrites.

---

## 2. Product intent and Pranav's opinions

### 2.1 What Pranav liked about quiet.md

- The folder page is a **spatial browsing surface**: frosted folder cards with stacked paper previews, live note thumbnails, and a dense grid.
- quiet.md has no conventional tab strip. The folder page is the window; browsing feels like moving through places, not switching documents.
- The folder is the navigation unit. The design felt new and creative compared with a normal file explorer.

The second screenshot from the originating session shows this: a quiet.md window with a left folder list and a full-window grid of folder cards, with no tab strip and no Base-style toolbar.

### 2.2 Why the folder view was merged into Bases

- Pranav's stated principle at the time: *"as Basalt is parity of Obsidian we should not allow anything that could different than Obsidian."*
- The folder view was expected to stay small, so reusing the Bases card surface looked sufficient.
- Bases already had cards, previews, DnD, and a `.base` model; a separate folder module looked like duplication.
- The merge made short-term reuse sense, but it conflated **sharing a renderer** with **sharing a domain model**.

### 2.3 Why it now hurts

- Pranav wants to add more folder-specific features, starting with manual order and likely more.
- A plain folder tab currently shows Base vocabulary and controls (`Default view`, Filter, Group, Properties) that do not belong to a folder.
- The easy fix — hide those controls — is explicitly rejected as a bandage: *"it would not solve any problem it will be just bandage."*
- Folder features such as manual order are not Obsidian Bases semantics. Persisting them into a `.base` file would be the actual parity violation.

Direct quotes from Pranav's brief:

> "most easiest solution is simply hide the broken filter like properties, filters etc for folder view but it would not solve any problem it will be just bandage i need understand what i need from folder view"

> "this folder view was inspired from quite.md ... which design choice made lots of sense as it new and creative"

> "note i am fine the bases card using previewRegistry using ui pattern as folder view that is not concern at all"

> "folder view feature like manual order and other features we add will not correct for obsidian base file right?"

### 2.4 What Pranav wants from this discussion

1. Decouple the **Bases card/surface** and the **folder surface**.
2. Keep the Bases card using `previewRegistry` and the same UI pattern as the folder view. That sharing is explicitly fine.
3. Remove the Base-derived extra chrome from a simple folder view.
4. Understand the correct conceptual model instead of applying a quick hide.
5. Stay Obsidian-compatible in the way that matters.

### 2.5 The open confusion

Pranav described the choice as *"2 models like using tabstrip or using folder view pattern."* The doc's answer is that this is a category error: those are different layers, not competing models. See §5.

---

## 3. Verified current behavior

Line numbers are approximate as of 2026-12-13. Re-verify symbols before editing.

### 3.1 Routing and tabs

- A folder is opened as a URI, not as a document. `folder://<path>` is a tab path.
- `shared/actions/openEntry.ts` — `routeEntry`:
  - `view://<type>` routes directly to a registered view type.
  - `isFolderUri(path)` **or** a tree node with `kind === "folder"` routes to `{ kind: "view", type: "base" }`.
- `shared/actions/workspaceActions.ts` normalizes folders with `folderUriFor(...)`; plain folder clicks use `mode: "current"` plus `sourceTabId` so the folder's subfolder navigation rewrites the owning tab and its history.
- `features/tabs/lib/tabEntry.ts` and `restoreViewType.ts` fall back to view type `"base"` for folder paths.
- `shared/session/reconcileRestoredTabs.ts` keeps `folder://` paths on restore; `shared/actions/repointPaths.ts` rewrites them on rename/move.
- `app-shell/Workspace.tsx` suppresses `LeafHeader` for folder paths, so a folder leaf shows the tab strip plus the Bases toolbar. A `.base` leaf shows `LeafHeader` plus the Bases toolbar.
- There is **no separate folder view type**.

**Window tabs are the navigation container.** A folder is a peer of documents in the tab collection, not a separate application mode. Splits, pinning, duplicate paths, per-tab history, and snapshot restore all assume this.

### 3.2 One component, one controller, one toolbar

- `app-shell/registrations.ts` registers one view type, `base`, whose component is `BasesView`.
- `features/bases/components/BasesView.tsx` always renders `BasesToolbar`, `BasesLayoutBody`, and `FolderEntryDialogs`. Folder callbacks are passed unconditionally; the gates are inside the controller.
- `features/bases/hooks/useBasesController.ts` is one controller with folder branches:
  - `isVirtualFolder = isFolderUri(tab.path) && !result?.backing_base_path`
  - `isFolderEntrySurface = isFolderUri(tab.path) && (viewType === "cards" || viewType === "list")`
  - folder selection, manual order, layout, sort, folders-first, reset, and save-as-base handlers.
- `features/bases/components/BasesToolbar.tsx` is one toolbar. `isFolder` / `isVirtualFolder` only change a few branches; the control set is largely shared.

**Control matrix today**

| Control | Real `.base` | Virtual folder (`folder://`, no self-base) | Folder backed by `<folder>.base` |
|---|---|---|---|
| Back / Forward / breadcrumbs | absent | present | present |
| View switcher / `Default view` | views + add/rename/duplicate/delete + source picker | list + "Configure view" only | views + add/rename/duplicate/delete |
| Filter | shown, patches file | **shown, but backend rejects `folder://`** | shown, patches file |
| Sort | shown, Base sort | shown; folder patch | shown; partially local-only |
| Group | shown, patches file | **shown, but backend rejects `folder://`** | shown, patches file |
| Properties / formulas / summaries | shown, patches file | **shown, but backend rejects `folder://`** | shown, patches file |
| Search this view | shared | shared | shared |
| New | view-aware note | note + subfolder menu | note + subfolder menu |
| Export CSV | shown | shown | shown |
| Open source | shown | hidden | shown for backing `.base` |
| Reveal in file explorer | absent | present | present |
| Save as `.base` / Reset | absent | present | absent |
| Batch selection bar | absent | replaces toolbar | replaces toolbar |

The bold cells are the visible-but-broken cases. They are not merely visually wrong; they are non-functional.

### 3.3 Persistence reality

**Virtual folder state:**

- Stored in `WorkspaceDb` (`.basalt/workspace.redb`), table `folder_base_state`, keyed by normalized folder path. The vault root is the empty-string key.
- The row currently holds only four concepts: `view_type`, `sort`, `folders_first`, `manual_order`.
- `crates/basalt-napi/src/commands/bases/folder_state.rs` exposes `patch_folder_base`, `reset_folder_base`, and `save_folder_as_base`.
- `patch_folder_base` validates only `view_type`; the other fields are stored as-is.
- Opening, sorting, or manually reordering a virtual folder does **not** create or mutate a `.base` file. Tests enforce "zero `.base` created" for folder queries and folder patches.

**Real `.base` state:**

- `.base` YAML lives in the vault, is read per query, and is written through `save_base` / `patch_base_and_query`.
- `crates/basalt-napi/src/commands/bases/mod.rs::resolve_base_path` rejects any path whose extension is not `.base`. This is why Filter/Group/Properties fail on a virtual folder: those popovers all receive the same `patch` callback, `useBasesController` computes `saveTarget = backing_base_path ?? tab.path`, and for a virtual folder `tab.path` is `folder://...`.

**The three current folder modes:**

1. **B — real `.base` file.** Full Base surface.
2. **VF — virtual folder.** `folder://` with no `<folder>.base`. State in WorkspaceDb.
3. **FB — folder backed by `<folder>.base`.** A `<folder>/<folder>.base` file exists, so the folder query reads it as the authoritative config and stops using the WorkspaceDb row for config.

FB is the source of a subtle identity flip: if a `<folder>.base` appears (via explicit export or externally), the same tab silently changes from "edit WorkspaceDb state" to "edit the `.base` file." There is no marker, transition, or UI message. Folder rename/move also migrates WorkspaceDb keys but does not rename the self-base, so a renamed folder can silently lose its backing config and leave the old `.base` as an ordinary asset.

**Read-time writes:**

- Folder queries can write migrated `manual_order` back to WorkspaceDb.
- `.base` queries can rewrite an existing `.base` file's view data-bag for `manualOrder` migration.
- The second is a correctness/parity problem independent of this split: opening a file should not mutate it.

**Dead code / drift:**

- `FolderBaseViewState` in `crates/basalt-bases/src/folder_state.rs` was built to hold the full Base view surface (filters, global filters, order, group, limit, summaries, view data, formulas, display names) and apply `BaseConfigPatch`. It is `#[allow(dead_code)]`, unused outside tests and the YAML renderer.
- `FolderBaseState` stores `manual_order` by row key today; ADR-0121 still says "child name." That is documentation drift.
- `DEFAULT_FOLDER_BASE` and `DEFAULT_BASE` duplicate the same YAML in two crates.
- Folder view does not use the `VaultSession` base query cache (ADR-0128's session cache); it uses the stateless folder evaluator.

### 3.4 Tests that pin the current behavior

- `apps/desktop/src/renderer/features/bases/components/BasesView.folder.test.tsx` — 14 folder integration tests: in-place navigation, re-query, Cards→List, selection, drag to manual + move, list reorder, persistence of layout/sort/folders-first/manual order, reset/save-as-base, hydration, rename/delete, duplicate, selection gating, skeleton.
- `BasesToolbar.test.tsx` — unified controls plus folder breadcrumbs/new/overflow/filter suggestions/row height.
- `FolderCard.test.tsx` — SVG silhouette, 3 previews, image/ext badges, empty tiles, drop fan, note creation, OS drop, click routing.
- `FolderBreadcrumbs.test.tsx` — ancestor navigation, vault root, compact hidden-folder menu.
- `openEntry.test.ts` / `workspaceActions.test.ts` / `tabs/store/core/navigation.test.ts` — folder routing, in-place navigation, per-tab folder history.
- Rust: folder state round-trip, manual order migration, self-base authority, export clears state, zero `.base` creation.

### 3.5 History

| Commit / ADR | What it did |
|---|---|
| `24f72d139` (2026-12-03) | Added virtual folder evaluation and sidebar folder navigation to the existing Bases surface. |
| `4ca2ec114` (2026-12-03) | Added a real `FolderToolbar.tsx` with Back/Forward, breadcrumbs, search, New, one View/Sort menu, Refresh/Reveal/Copy path/Open backing `.base`/Search vault. No Filter/Group/Properties. |
| `c6dc225ba` (2026-12-03) | Removed `LeafHeader` for folder tabs so the folder leaf is a single strip. |
| `c90bd1da2` | Persisted folder state in WorkspaceDb (ADR-0121 implementation). |
| `f7f090d91` (2026-12-07) | **Deleted `FolderToolbar` and unified controller/toolbar/config popovers (#327).** This is the merge that produced the current screenshot. |
| ADR-0121 (Accepted) | Folder state in WorkspaceDb; no auto-materialized `.base`; `.base` only on explicit create/export. |
| ADR-0124 (Accepted) | Folder reuses `basalt-bases` + `BasesView`; in-place subfolder navigation with tab-scoped history; pointer DnD center-zone move vs edge/gap manual reorder. |
| ADR-0128 (**Proposed**) | One unified Base surface and toolbar for `.base` and `folder://`; folder as a "thin source adapter." This is the decision to supersede/amend. |
| ADR-0131 (Accepted) | Every toolbar edit is a typed native patch; renderer never writes YAML. |

---

## 4. Diagnosis

### 4.1 What the merge got right

- Reusing `basalt-bases` as the query/evaluation engine: canonical reuse, no second query stack.
- Reusing the card renderer and `previewRegistry`: one visual language, one preview pipeline.
- Reusing DnD geometry, selection, virtualization, and context menu primitives.
- Keeping folder state out of the vault via `WorkspaceDb`: correct containment, and exactly the right Obsidian-parity move.
- Avoiding a parallel grid store: still the right call.

### 4.2 What the merge got wrong

- It shared the **controller**, **toolbar**, and **configuration model**, not just the renderer.
- It made folder view a **fake Base**: a four-field Base-shaped state row and a Base toolbar in front of controls the backend does not support.
- It exposed Filter/Group/Properties/formulas/summaries/column reorder on a surface that cannot persist them.
- It made `FolderBaseViewState` dead code — the full Base-shaped folder state was designed but never wired.
- It offered table/kanban layouts for folders but persisted only cards/list.
- It made "Manual" a folder-only sort option while the Base engine still understands and migrates `manualOrder` inside `.base` files.
- It created the FB identity flip and the self-base rename gap.
- It made reading a `.base` capable of rewriting it during `manualOrder` migration.

### 4.3 Root cause

The merge confused **parity of files** with **parity of chrome**.

Obsidian never sees Basalt's UI. What must remain compatible is the vault's files and their semantics. ADR-0121 already guaranteed that for folder state by putting it in WorkspaceDb. Reusing the Base *query engine* was fine. Reusing the Base *document model and toolbar* was the overreach.

The current merge actually creates a parity risk: `manualOrder` is a Basalt extension, and `.base` files can carry/migrate it. Folder view is not the parity problem; the Base-shaped persistence of folder concepts is.

### 4.4 Why hiding controls is a bandage

Hiding Filter/Group/Properties would leave:

- the same Base-shaped controller and `patch` channel underneath,
- the same dead `FolderBaseViewState` and unsupported persistence paths,
- the same temptation to implement the next folder feature as another Base config branch,
- the same FB identity flip and self-base edge cases,
- the same `.base` read-time migration.

The next folder feature would reopen the same question. The fix must move the boundary, not the buttons.

---

## 5. Conceptual model

### 5.1 Three layers, not two

```text
Workspace layer     tabs / panes / splits          where a thing is open
Surface layer       note | folder view | Base      what the thing is
Presentation layer  cards | list | table           how rows are drawn
```

- **quiet.md collapses the workspace and surface layers.** One window has one page (`View::Folder`, `View::Doc`, ...). There is no tab collection, no per-tab history, and multiple contexts are multiple windows. The folder page owns the window header.
- **Basalt keeps them separate.** One durable tab model, split panes, per-tab history, snapshot restore, rename/move repointing. A folder is a tab path. A `.base` is a tab path. Both are content surfaces inside tabs.

Therefore:

- **Tab strip vs folder view is not either/or.** The tab strip owns placement; the folder view owns content. They compose.
- Basalt **can** copy quiet.md's folder page as a content surface. It already did.
- Basalt **cannot** copy quiet.md's no-tab window model without breaking routing, per-tab Back/Forward, splits, restore, and the one-route invariant.
- If Pranav wants the chromeless quiet.md feel, that is a **focus mode** question (hide tab strip / side docks), not a folder-view question.

The right choice is not "two navigation models." It is "one navigation model, two content surfaces, one presentation kit."

### 5.2 The contract sentence

> **A folder is a place, not a query.**

A Base asks "which rows match this definition?" A folder view asks "what is in this place, and how do I want it arranged?" That sentence decides most of the ownership questions below.

### 5.3 What folder view owns

**Verbs**

- Browse: breadcrumbs, Back/Forward, open subfolder, open note/asset.
- Arrange: cards/list, folder-native sort, folders-first, manual order.
- Act: select, rename, duplicate, delete, move, drag into folder, drag to reorder.
- Create: new note, new folder.
- Find: search within the folder.
- Preview: note thumbnails and folder-stack previews.
- Future folder features: pinned items, covers, per-folder memory, recents, pinned ordering, etc.

**State**

- layout: `cards` | `list`
- sort: `name` | `modified` | `created` | `kind` | `manual`
- direction: `asc` | `desc`
- folders_first: boolean
- manual_order: row keys
- future folder-scoped fields, versioned

**Toolbar (single compact row under the tab strip)**

- Back / Forward / breadcrumbs
- Search within folder
- Sort (folder-native options only)
- Folders first
- Cards / List toggle
- New note / New folder
- Overflow: Refresh, Reveal, Reset view, optional Export as `.base`
- Item count

### 5.4 What folder view does **not** own

- Base views / `Default view` / Add view / Configure view / view definitions.
- Filter over arbitrary properties.
- Group by.
- Properties picker / formulas / summaries.
- Table and Kanban layouts. These are data views, not browsing surfaces; the persistence is already broken for folders.
- Base source picker / row source.
- Export CSV (a query-result operation; folder view is not a query).
- Manual order as a Base concept. Manual order is folder-only.

**Important:** if a future folder feature needs a small filter (for example, "show only images"), treat it as a **folder presentation filter** with a fixed folder-native vocabulary. Do not rebuild the Base filter builder inside folder view. The moment folder view needs saved arbitrary queries, that is a Base, and the UI should offer "Save as Base" / "Open as Base."

### 5.5 What Base owns

- The `.base` document: views, filters, global filters, formulas, properties, groups, summaries, limits, row source, layout options, table/kanban.
- Portable YAML semantics.
- Base config patches and `.base` file writes.
- Export CSV.
- Base-only chrome.

**Manual order is not a Base concept.** The Base engine may still read an existing `manualOrder` in a view data-bag for byte-preservation, but Basalt should stop generating it, stop migrating it by rewriting `.base` files, and stop offering "Manual" in Base sort. Folder view owns manual order.

### 5.6 Shared boundary: share pixels, not state

**Share:**

- `previewRegistry`, `DocumentPreview`, `PreviewFrame`
- `NoteCard`, `FolderCard`, card grid, list rows
- virtualization
- DnD geometry/state machine
- selection primitives and context-menu shell
- preview caches and LRU behavior

**Do not share:**

- the Base controller or config patch channel
- the Base view/definition model
- the Base toolbar
- folder state inside `.base` documents

The shared kit should take a **neutral presentation item** (key, path, title, kind, preview, child count, badges) plus callbacks. Each surface adapts its own rows to that item. The kit must not know what a Base view, filter, or formula is.

**Layering constraint:** Basalt forbids cross-feature imports (`features/folders` cannot import `features/bases`). The card kit currently lives in `features/bases/components`. Therefore the implementation order must be:

1. Extract the presentational kit to a shared layer (`packages/views` for previews/card shell; `shared/` only if cross-feature wiring is needed) with a pure move and unchanged tests.
2. Then introduce the folder feature/surface.

Do not create `features/folders` first and import the card kit out of `features/bases`.

---

## 6. UI target

### 6.1 Folder view

```text
TabStrip
└── FolderView
    ├── FolderToolbar
    │   ├── Back / Forward / Breadcrumbs
    │   ├── count
    │   ├── Search
    │   ├── Sort (Name / Modified / Created / Kind / Manual)
    │   ├── Folders first
    │   ├── Cards / List
    │   ├── New note / New folder
    │   └── overflow: Refresh / Reveal / Reset / Export as .base
    ├── optional selection bar (replaces toolbar while selecting)
    └── CardGrid | ListRows
        ├── FolderCard (stack preview)
        └── NoteCard (thumbnail)
```

No `Default view`, no Filter, no Group, no Properties, no formulas, no summaries, no table/kanban, no "Open source."

### 6.2 Base view

Unchanged from today's full Base surface: view switcher, Filter, Sort, Group, Properties, Search, New, Export CSV, table/cards/list/kanban as supported.

### 6.3 Chrome budget

quiet.md has one 48px header because it has no tab strip. Basalt has a 39px tab strip plus the surface toolbar. The goal is not to erase the tab strip; it is to keep the folder toolbar to **one compact row** and avoid a second row of Base controls. That gets close to quiet.md's density while preserving Basalt's navigation model.

If the user wants the full quiet.md "window is the folder" feel, implement a **focus mode** that hides the tab strip and side docks — a separate feature, not a change to folder view's identity.

---

## 7. Options

### Option A — Distinct `folder` view type (recommended)

- `folder://` routes to a registered `folder` view, not `base`.
- `features/folders` owns `FolderView`, `FolderToolbar`, `useFolderViewController`, folder selection/actions.
- `features/bases` owns `BasesView`, `BasesToolbar`, Base config.
- Shared card/preview kit extracted to `packages/views` / shared presentation layer.
- Backend exposes folder-specific commands that reuse `basalt-bases` as a library.
- Folder state schema is folder-native and versioned in WorkspaceDb.
- Collapse FB: folder view never auto-adopts `<folder>.base`.
- Export as `.base` remains an explicit bridge.

**Pros:** honest identity, clean controller/toolbar, future folder features have a natural home, no broken visible controls, no Base-shaped folder state.
**Cons:** more upfront work; view registry/restore migration; shared kit extraction; larger diff.
**Risk:** medium, but mostly mechanical if sequenced as extract → split → remove.

### Option B — One `base` view type with a dispatcher (transitional)

- Keep `folder://` routing to `base`.
- Split `BasesView` into `BaseSurface` and `FolderSurface` behind a dispatcher.
- Give each surface its own controller and toolbar, but keep one view type and one component entry.
- Do not add Base controls to the folder toolbar.

**Pros:** smaller change; no view registry/restore migration; can land incrementally.
**Cons:** the persisted view type still lies (`base` for a folder); shared code stays in `features/bases`; the next contributor is still tempted to thread folder features through Base config; the boundary is weaker.
**Use only as an intermediate commit.**

### Option C — Hide the controls (rejected)

- Keep the unified controller/toolbar; conditionally hide Filter/Group/Properties/table/kanban for folders.

**Pros:** smallest diff.
**Cons:** leaves the Base-shaped controller, dead state, broken patch channel, FB identity flip, and `.base` read-time writes. It is the bandage Pranav explicitly rejected.

### Comparison

| Axis | A: distinct folder view | B: dispatcher | C: hide controls |
|---|---|---|---|
| View identity | Honest (`folder`) | Still `base` | Still `base` |
| Controller | Separate | Separate-ish | Shared, branched |
| Toolbar | Separate folder toolbar | Separate toolbar | Shared, hidden items |
| Persistence | Folder-native schema | Folder-native schema | Base-shaped row |
| Future folder features | Natural home | Workable | Thread through Base config |
| Broken Base controls gone | Yes | Yes | Yes, but code remains |
| `.base` read-time writes | Can remove | Can remove | Likely remains |
| Migration cost | Medium | Low–medium | Low |
| Long-term clarity | Best | Transitional | Worst |

---

## 8. Recommended target architecture (proposal)

This section is a proposal. It is not approved. Use it to structure the discussion and the eventual ADR.

### 8.1 Frontend

- **Routing:** `openEntry` routes `folder://` and tree folders to view type `folder`.
- **Registry:** register `folder` with the folder icon, main-editor placement, no file extension, component `FolderView`.
- **Tab restore:** one-way normalization: a persisted tab with viewType `base` and a `folder://` path restores as `folder`.
- **`features/folders`:**
  - `FolderView.tsx`
  - `FolderToolbar.tsx`
  - `useFolderViewController.ts`
  - `useFolderSelection.ts`
  - folder commands (new note/folder, move, rename, delete, reorder)
  - folder state types
- **`features/bases`:** unchanged Base surface, minus folder branches and manual sort.
- **Shared kit:**
  - `packages/views` for `DocumentPreview`, `PreviewFrame`, `NoteCard`, `FolderCard`, card/list presentation.
  - A neutral `PreviewItem` / `CardItem` type.
  - A thin adapter in each feature maps its rows to the neutral item.
  - If a wiring hook needs both features, put it in `shared/`, never in a feature.

### 8.2 Backend

- Keep `crates/basalt-bases` as the query/evaluation engine. Do not fork it.
- Add a folder-specific command surface:
  - `run_folder_view_window`
  - `patch_folder_view`
  - `reset_folder_view`
  - `export_folder_view_as_base`
- Keep `patch_base_and_query` / `save_base` for real `.base` files only.
- `FolderViewState` becomes a versioned, folder-native schema:
  ```text
  {
    version: 1,
    layout: "cards" | "list",
    sort: { property: "name" | "modified" | "created" | "kind" | "manual", direction: "asc" | "desc" },
    folders_first: boolean,
    manual_order: string[]
  }
  ```
  Future fields (pins, covers, recents) extend this schema. No filters/groups/properties/formulas/views.
- `run_folder_view_window` should still share the existing folder evaluator internally; the change is the command contract and state shape, not a second query engine.

### 8.3 Data rules

- Opening or sorting a folder never creates or mutates a `.base` file.
- Opening a `.base` never mutates it. Remove query-time `manualOrder` rewrites.
- Manual order lives only in folder state.
- Folder view never auto-adopts `<folder>.base`. Collapse the FB mode:
  - A `.base` is opened as a Base.
  - A folder is opened as a folder.
  - Export is explicit.
- If a `.base` file is explicitly exported, it is a portable Base document. Do not inject Basalt-only `manualOrder`, `folders_first`, or other folder concepts.
- If a `.base` already contains unknown keys, preserve them byte-for-byte on write.

### 8.4 Deletions / cleanup

- `FolderBaseViewState` (dead full Base-shaped folder state).
- `DEFAULT_FOLDER_BASE` and the duplicated default YAML.
- Folder branches inside `useBasesController` / `BasesToolbar` after the split.
- `manual` sort in the Base surface.
- Self-base auto-read / FB mode.
- Query-time `.base` migration writes.
- Folder selection/dialog wiring from `BasesView`.
- Any `Default view` label on folder surfaces.

### 8.5 Sequencing

1. **Extract** the presentational card/preview/grid/list kit with a pure move; keep all tests green.
2. **Add** folder-native state + commands alongside the current behavior (no UI switch yet).
3. **Introduce** the `folder` view type, controller, and toolbar; route folder paths to it.
4. **Remove** Base chrome from folder and folder branches from Base.
5. **Collapse** FB and remove read-time `.base` writes.
6. **Migrate** persisted state and old folder tabs; update glossary/ADRs.
7. **Probe** behavior and benchmark at 25k.

Do not combine steps 1 and 3 into one big-bang change.

### 8.6 Verification / probes

At minimum:

- Open a folder → no `.base` file created or modified anywhere in the vault.
- Sort/reorder a folder → only the WorkspaceDb row changes; restart preserves order.
- Open a `.base` → file bytes unchanged.
- Folder tab toolbar contains no Filter/Group/Properties/`Default view`/table/kanban.
- Base tab still contains the full Base controls.
- Folder cards and Base cards both use `previewRegistry`; previews match.
- Folder DnD: center-zone move into subfolder; edge/gap reorder switches to manual; descendant/self drop rejected.
- Old persisted tab (`viewType: "base"`, `folder://` path) restores as folder.
- Old WorkspaceDb folder rows with Base-shaped sort values migrate.
- Rename/move a folder updates history, tab path, and folder state keys.
- 25k-note benchmark: no regression in folder open, card scroll, or typing.

---

## 9. Obsidian parity argument

Pranav's original constraint was *"we should not allow anything that could different than Obsidian."* Taken literally, folder view itself must be deleted, because Obsidian has no folder page. He clearly wants to keep it. The workable rule is:

> **Vault-observable parity:** Basalt may have better browsing surfaces, but it must not put non-standard state into the vault or change how Obsidian reads it.

Under that rule:

- Folder state in `WorkspaceDb` is parity-safe. The vault stays clean.
- A dedicated folder view is parity-safe. Obsidian never needs to render it.
- `.base` files must remain portable documents. Do not store folder-only concepts in them.
- The current merge is the parity risk, because `manualOrder` is a Basalt extension that can be written/migrated into `.base` view data.
- Basalt already has deliberate UI divergences (ADR-0043 lists several). Folder view is one more, and is acceptable as long as it does not change vault semantics.

A useful sentence for the ADR:

> Obsidian does not need to render your folder view; it needs to open your vault without surprises.

---

## 10. What the next model should not do

- Do not start by hiding Filter/Group/Properties. That is Option C.
- Do not fork the card renderer or create a second preview pipeline. Share the kit.
- Do not add filters/groups/properties to folder state to "make the toolbar honest."
- Do not write folder state into `.base` or generate Basalt-only keys.
- Do not delete existing `<folder>.base` files; they are user data.
- Do not add a route for folder view. Navigation is state-driven; there is exactly one route (`/`).
- Do not break tab persistence, per-tab history, split panes, or rename/move repointing.
- Do not try to transplant quiet.md's no-tab window model. Copy the folder page, not the window model.
- Do not assume the current ADR-0124 "single owner" clause is immutable. It was written before the folder-feature direction was known; this brief argues for amending it.

---

## 11. Open decisions

These are the questions that need Pranav's call before implementation. Recommendations are marked, not decided.

| # | Decision | Options | Recommendation | Why |
|---|---|---|---|---|
| 1 | Folder view identity | distinct `folder` view type vs one `base` dispatcher | **Distinct `folder` view type** | Honest identity; clean boundary; future folder features have a home. |
| 2 | Folder layouts | Cards/List only vs keep Table/Kanban | **Cards + List only** | Table/Kanban are data views; folder persistence already broken for them. |
| 3 | `<folder>.base` auto-adopt | keep FB vs collapse FB | **Collapse FB; no auto-adopt** | Removes identity flip and self-base rename gap; Base is opened explicitly. |
| 4 | Export as `.base` | remove vs keep in overflow | **Keep as explicit export** | Parity escape hatch; already implemented; must be lossy-labeled. |
| 5 | Manual order | folder-only vs Base too | **Folder-only** | Not an Obsidian Bases concept; actual parity risk. |
| 6 | Term | "folder base" vs "folder view" | **Rename to folder view in glossary/ADRs** | "Folder base" caused the model confusion; the user naturally says folder view. |
| 7 | Folder state sync | machine-local vs synced | **Decide now** | WorkspaceDb is machine-local (ADR-0121). Future folder features may expect sync; this is a product call. |
| 8 | Folder filtering | none vs fixed kind chips | **Prefer none initially; fixed kind chips only if needed** | Arbitrary property filters rebuild Bases. A small fixed vocabulary can stay folder-native. |
| 9 | Shared kit scope | full extraction vs minimal card shell | **Start minimal, pure move** | Avoid a second abstraction layer; share the card/preview shell first. |
| 10 | Focus mode | separate vs part of folder view | **Separate feature** | The quiet.md chromeless feel is a workspace-chrome question, not folder identity. |

---

## 12. Source map

### ADRs

- `docs/adr/native-features/0121-folder-base-workspacedb-persistence.md` — folder state in WorkspaceDb; no auto `.base`; explicit export only. **Accepted.** Has doc drift (`manual_order` child names vs row keys).
- `docs/adr/native-features/0124-folder-base-architecture-and-dnd.md` — folder reuses `basalt-bases` + `BasesView`; in-place navigation; zone DnD. **Accepted.** Its "single owner" clause is the one this brief would amend.
- `docs/adr/native-features/0128-bases-cached-query-and-unified-surface.md` — unified Base surface/toolbar; folder as "thin source adapter." **Proposed.** The toolbar clause is the direct cause of the screenshot.
- `docs/adr/native-features/0131-rust-owned-base-config-patches.md` — typed patches; renderer never writes YAML. **Accepted.**
- `docs/adr/ui-layout/0062-navigation-surfaces.md` — durable tabs, per-tab history, one route, `folder://` as a tab path.
- `docs/adr/ui-layout/0043-workspace-layout.md` — split tree, tab model, deliberate divergences.
- `docs/adr/ui-layout/0125-unified-card-preview-surface.md` — card surface/thumbnail isolation.
- `docs/adr/ui-layout/0134-document-preview-pipeline.md` — preview pipeline, LRU, frame-budgeted mounts.

### Frontend anchors

- `apps/desktop/src/renderer/shared/actions/openEntry.ts` — `routeEntry`, folder → `base`.
- `apps/desktop/src/renderer/shared/actions/workspaceActions.ts` — `folderUriFor`, in-place navigation, `sourceTabId`.
- `apps/desktop/src/renderer/features/tabs/lib/tabEntry.ts` — folder fallback `"base"`.
- `apps/desktop/src/renderer/features/tabs/lib/restoreViewType.ts` — folder restore `"base"`.
- `apps/desktop/src/renderer/features/tabs/components/TabStrip.tsx` — folder tab presentation (`isFile: false`).
- `apps/desktop/src/renderer/app-shell/Workspace.tsx` — `LeafHeader` suppression for `folder://`.
- `apps/desktop/src/renderer/app-shell/registrations.ts` — `base` view registration, no `folder` type.
- `apps/desktop/src/renderer/features/bases/components/BasesView.tsx` — one leaf for both.
- `apps/desktop/src/renderer/features/bases/components/BasesToolbar.tsx` — one toolbar, folder branches.
- `apps/desktop/src/renderer/features/bases/hooks/useBasesController.ts` — one controller, `isVirtualFolder`, folder handlers.
- `apps/desktop/src/renderer/features/bases/hooks/useFolderBaseActions.ts` — folder IPC actions.
- `apps/desktop/src/renderer/features/bases/hooks/useGridCardDrag.ts` — DnD geometry.
- `apps/desktop/src/renderer/features/bases/components/CardsBody.tsx` / `ListBody.tsx` / `BasesLayoutBody.tsx` — shared layout bodies.
- `apps/desktop/src/renderer/features/bases/components/NoteCard.tsx` / `FolderCard.tsx` — card surfaces.
- `apps/desktop/src/renderer/features/bases/components/FolderBreadcrumbs.tsx` — folder navigation.
- `apps/desktop/src/renderer/features/bases/components/ViewConfigPopover.tsx` / `FilterBuilderPopover.tsx` / `SortGroupPopover.tsx` / `PropertiesPickerPopover.tsx` — Base-shaped config UI.
- `packages/views/src/components/DocumentPreview.tsx` / `PreviewFrame.tsx` / `registry/preview-registry.ts` — shared preview kit.

### Backend anchors

- `crates/basalt-bases/src/folder.rs` — folder evaluation; `DEFAULT_FOLDER_BASE`; self-base read; synthetic `this`.
- `crates/basalt-bases/src/folder_state.rs` — `FolderBaseState`, dead `FolderBaseViewState`, manual-order migration, YAML export.
- `crates/basalt-bases/src/query.rs` — shared evaluator; manual-order precedence; folder row projection.
- `crates/basalt-napi/src/commands/bases/query.rs` — `run_base` / `run_base_window`; `folder://` branch; self-base resolution; read-time writes.
- `crates/basalt-napi/src/commands/bases/patch.rs` — `patch_base_and_query` (real `.base` only).
- `crates/basalt-napi/src/commands/bases/folder_state.rs` — `patch_folder_base`, `reset_folder_base`, `save_folder_as_base`.
- `crates/basalt-napi/src/commands/bases/mod.rs` — `resolve_base_path` rejects non-`.base`.
- `crates/basalt-napi/src/core/workspace/folder_base.rs` — WorkspaceDb folder row, patch/reset, rename/move rekey.
- `crates/basalt-napi/src/core/workspace/persistence.rs` — `folder_base_state` table.

### Tests

- `apps/desktop/src/renderer/features/bases/components/BasesView.folder.test.tsx`
- `apps/desktop/src/renderer/features/bases/components/BasesToolbar.test.tsx`
- `apps/desktop/src/renderer/features/bases/components/FolderCard.test.tsx`
- `apps/desktop/src/renderer/features/bases/components/FolderBreadcrumbs.test.tsx`
- `apps/desktop/src/renderer/shared/actions/openEntry.test.ts`
- `apps/desktop/src/renderer/shared/actions/workspaceActions.test.ts`
- `apps/desktop/src/renderer/features/tabs/store/core/navigation.test.ts`
- `crates/basalt-napi/src/commands/bases/tests.rs`
- `crates/basalt-napi/src/core/workspace/folder_base_tests.rs`
- `crates/basalt-bases/src/folder_tests.rs`

### quiet.md references

- `/home/pranav/Projects/quiet-md/src/app.rs` — `View` enum, one main-pane page.
- `/home/pranav/Projects/quiet-md/src/folders.rs` — `open_folder`, breadcrumbs, folder page state.
- `/home/pranav/Projects/quiet-md/src/folder_page.rs` — one-level folder page.
- `/home/pranav/Projects/quiet-md/src/folder_card.rs` — folder card visuals.
- `/home/pranav/Projects/quiet-md/src/nav_history.rs` — window-level, document-only history.
- `/home/pranav/Projects/quiet-md/docs/design/workspaces.md` — top-level folders as peers.
- `docs/research/quiet-md-vs-basalt-2026-12.md` — Basalt's earlier comparison; §1 notes Basalt stacks `TabStrip` + `FolderToolbar` + selection bar while quiet.md has one 48px header.

### Screenshots from the originating session

- **Basalt screenshot:** a folder tab (`Dashboard`) showing `Default view`, `6 results`, Filter, Sort, Group, Properties, search, New, kebab. The cards are folder/note previews. This is the current coupled surface.
- **quiet.md screenshot:** a window showing a left folder list and a full-window grid of folder cards with paper-stack previews. No tab strip, no Base toolbar.

---

## 13. One-line summary

> **Tabs own placement, the folder view owns browsing, Bases owns queries, and the card kit owns pixels. Share the pixels, not the model.**

---

## Appendix A — Current vs target component tree

### Current

```text
TabStrip
└── BasesView (registered as "base" for both paths)
    ├── BasesToolbar
    │   ├── folder: Back/Forward/Breadcrumbs
    │   ├── Base: Default view / Filter / Sort / Group / Properties
    │   ├── New (folder menu or Base newItem)
    │   └── overflow (Export CSV, Open source, Reveal, Save as .base, Reset)
    └── BasesLayoutBody
        ├── CardsBody → NoteCard / FolderCard
        ├── ListBody
        ├── KanbanBody
        └── BaseTableGrid
```

### Target

```text
TabStrip
├── FolderView (view type "folder", path folder://...)
│   ├── FolderToolbar
│   │   ├── Back/Forward/Breadcrumbs
│   │   ├── Search / Sort / Folders first / Cards|List
│   │   ├── New note / New folder
│   │   └── overflow: Refresh / Reveal / Reset / Export as .base
│   └── CardGrid | ListRows
│       ├── FolderCard
│       └── NoteCard
└── BasesView (view type "base", path *.base)
    ├── BasesToolbar
    │   ├── Default view / Filter / Sort / Group / Properties
    │   ├── Search / New / Export CSV
    │   └── overflow
    └── BasesLayoutBody
        ├── CardsBody → NoteCard / FolderCard? (only if a Base legitimately renders folders)
        ├── ListBody
        ├── KanbanBody
        └── BaseTableGrid
```

Both surfaces use the same `DocumentPreview` / `previewRegistry` chain behind `NoteCard` / `FolderCard`.

## Appendix B — Toolbar control matrix (target)

| Control | Folder view | Base |
|---|---|---|
| Back / Forward / breadcrumbs | Yes | No |
| Search this surface | Yes | Yes |
| Sort | Folder-native (name/modified/created/kind/manual) | Base sort (properties) |
| Folders first | Yes | No (or a Base view option only if explicitly designed) |
| Cards / List | Yes | Yes |
| Table / Kanban | No | Yes |
| Filter | No | Yes |
| Group | No | Yes |
| Properties / formulas / summaries | No | Yes |
| View definitions / Default view | No | Yes |
| New note / New folder | Yes | New row/item per Base semantics |
| Export CSV | No | Yes |
| Export as `.base` | Yes (explicit, lossy) | N/A |
| Reveal | Yes | No |
| Reset view | Yes | No |
| Open source | No | Yes |

## Appendix C — Migration checklist

- [ ] Extract shared card/preview kit to a shared layer; pure move; tests unchanged.
- [ ] Add folder-native `FolderViewState` (versioned); keep old read path until migration lands.
- [ ] Add folder-specific commands; reuse `basalt-bases` evaluator.
- [ ] Register `folder` view type; route `folder://` to it.
- [ ] One-way restore: persisted `base` tab with `folder://` path → `folder`.
- [ ] Migrate WorkspaceDb folder rows: Base-shaped sort values → folder-native; table/kanban → cards.
- [ ] Move manual order reads/writes to folder state only.
- [ ] Remove query-time `.base` writes / `manualOrder` migration.
- [ ] Collapse FB: no auto-adopt of `<folder>.base`.
- [ ] Remove FolderToolbar/Base branches from `features/bases`; remove Base controls from folder.
- [ ] Remove dead `FolderBaseViewState`, duplicate defaults, folder branches.
- [ ] Preserve existing `<folder>.base` files as user data; do not delete.
- [ ] Update GLOSSARY: "folder view" as the domain term; "folder base" removed.
- [ ] Update ADR-0124 and supersede/amend ADR-0128's toolbar clause; new ADR records the split.
- [ ] Run probes from §8.6; benchmark at 25k; run lint/typecheck/tests.