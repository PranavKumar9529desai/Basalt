# Document identity

> **Amended (Stage 4, [ADR-0149](../foundations/0149-imperative-host-vault-runtime-app-api.md), [ADR-0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md)):**
> the inline title is native imperative DOM owned by the editor leaf controller
> (`features/editor/lib/controller/leafHeader.ts`, mounted from
> `leafController.ts` through `vanilla-primitive/`), not a React `createRoot`
> component. `TabsState` is deleted: tab/leaf state lives on the imperative
> `Workspace` tree, and per-canonical-path dirty/conflict/lease state lives on
> `DocumentAuthority` shared by every pane. `editorControllerRegistry`
> (`features/editor/lib/registry.ts`) indexes controllers by leaf/pane id with
> `findByPath` lookup, not by canonical path. Stem identity, atomic Rust rename,
> scroll-header layout, and the remote-change broadcast and single-flight save
> invariants stand.

- Status: accepted
- Absorbs: ADR-066

A note has three names and their roles are fixed. The on-disk stem (`Note` from `Note.md`) is the authoritative identity; the inline title is leaf chrome that reflects it and edits it through rename; the frontmatter `title` property is cosmetic (prose display and backlink labels) and is never changed by rename. Rename flows downhill: inline title → on-disk stem, with backlink labels falling back to the stem when frontmatter `title` is absent.

The inline title is a React component mounted with `createRoot` into a slot in the `.cm-sizer` above `.cm-contentContainer`, so it scrolls with the document and CodeMirror's `.cm-scroller` stays the sole scroll owner with virtualization intact. The editor carries `data-basalt-title`, selecting the scroller-title layout; `attachScrollHeader(view, slot)` in `packages/editor` owns insertion/cleanup and the layout flag, and the leaf owns the React root's lifecycle and re-renders it per tab (`key={tab.id}`). Reparenting needs a patched `@codemirror/view` gutter insertion (it inserts relative to `contentDOM.parentNode`, not `scrollDOM`) covering all four attachment sites, version-keyed to 6.39.15, pinned exactly in the workspace catalog and consumed as `catalog:default` with a root override forcing transitive consumers onto the same build. The `gutter-reparent` integration test pins the patch to the DOM tree; bumping CodeMirror without refreshing it breaks the sizer silently. Selection and cursor layers stay absolutely positioned and direction-agnostic.

Instant-created notes open with the title in edit mode and the whole name selected, driven by a transient `renameOnOpen` flag on `OpenableTabInput`/`TabModel` (mirroring `line`): set by `createNoteInstant`, carried onto the tab at creation and re-applied when an existing tab is re-targeted, and **excised from serialization** — persistence writes an explicit field list, which also fixes `line` leaking to disk. `leafType` remains serialized so graph tabs survive restart. The flag is consumed once via a per-tab-id set of auto-edited titles, so switching away and back never re-enters rename and rehydration cannot resurrect it.

Title interactions: display mode reads `getTabInfo` so a rename elsewhere updates immediately; click swaps to an edit input with the name selected; Enter commits, Esc cancels, blur commits if the name changed; an interrupted edit is committed fire-and-forget on unmount so tab switches never drop a rename. Backend errors (e.g. a name collision) render inline and keep the input in edit mode with the name re-selected. Commit is idempotent and guarded against Enter-then-blur double-fires. Affordances: F2 (and any chrome-level rename signal) enters the title edit; the tree context menu renames files, folders and attachments in place (`rename_note` for notes, `rename_path` for folders/attachments — folder renames rewrite vault-relative path-form wikilinks and move every nested document); the per-leaf ⋮ menu carries Rename / Pin / Copy path / Copy link / Close.

`rename_note(path, newName)` in the napi crate is the single rename endpoint, executed entirely in Rust: sanitize the name (strip trailing `.md`/`.markdown`, reject empty/invalid/path-containing values); enumerate candidate notes via `vault.note_paths()` + `vault.metadata(path).links` filtered by `NoteRename::matches` (trim, lowercase, `.md`-strip, bare-name or path-suffixed); register self-writes for the renamed note and every candidate; `std::fs::rename`; then read and rewrite each candidate's `[[wikilinks]]`, preserving path prefixes and writing back only files that changed (self-links inside the renamed note included); under the vault write lock drop the old document and re-add the renamed note plus changed candidates, with `index_remove(old)` + `index_upsert`; return `{ path, name, updated_files }` and emit no update event. The frontend orchestration `renameNote` invokes, then `refreshTree()` → `updateTabPaths([{ from, to }])`, which repoints the tab's path/title in place with a stable id, preserving leaf editor caches, undo history and dirty state. Tab ids are opaque and never derived from the path, so an id never names the old file after a rename; watcher self-write suppression keeps the rename's own writes from surfacing as conflicts.

**Multi-pane authority (ADR-016):** splitting a note mints a fresh opaque tab id pointing at the same path and mounts an independent `EditorController` per pane. CodeMirror 6 cannot share an `EditorState` (an immutable snapshot coupling text, selection, facets and plugin state), so `editorControllerRegistry` indexes active controllers by canonical path and forwards document changes directly: a `tr.docChanged` without `Transaction.remote` is broadcast to siblings with `excludePaneId`, and siblings dispatch the diff annotated `Transaction.remote.of(true)`. `@codemirror/history` ignores remote transactions, so each pane keeps an independent undo/redo stack. A single-flight, path-keyed save coordinator schedules one autosave per path (not per controller) and captures the latest state from the active/focused view, eliminating duplicate IPC and the silent last-write-wins clobber where a stale pane overwrote unsaved edits in another. All tabs sharing a path are marked dirty in `TabsState` together. Monaco-style detached `ITextModel` and `@codemirror/collab` were rejected as high-friction and overkill for two views in one thread.

**Invariants:**
- The stem is authoritative; frontmatter `title` is cosmetic and is never rewritten by rename.
- No per-keystroke React render for the title, no page-scroll outside CM, no second scroll owner.
- A rename is one atomic Rust action across filesystem, graph, index and wikilinks, with self-writes suppressed and only changed files returned.
- Transient flags (`line`, `renameOnOpen`) never reach disk; tab ids stay stable and opaque across path changes.
- Exactly one save in flight per canonical path; remote transactions never enter a local undo stack.

**Rejected — do not reintroduce:** a block-widget title (the kernel emits only `Decoration.replace` and there is no node to drive it); plain React + page-scroll (loses virtualization); a content-prefixed `# heading`; a column flex scroller, unpatched gutter reparenting (`setState` throws `NotFoundError`), or a grid transitional layout; per-pane autosave timers keyed by controller; a shared `EditorState`, Monaco-style document model or CRDT library.

**Non-goals:** renaming frontmatter `title`, general cross-pane selection/cursor sharing, and command-palette rename via a shared signal (future work). Known trade-off: rapid concurrent typing in both panes at the same sub-millisecond tick maps offsets through `ChangeDesc.mapPos()` and can shift a cursor by one character.
