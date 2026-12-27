# Insert menu: one catalogue, one engine, thin presenters

- Status: accepted (2026-12-18; amends ADR-099: the composer gains a generic prompt client and a `grid` surface, and the autocomplete provider registry moves out of `composer/`)

Today insertion has no single owner. The editor exposes six hand-written helpers in `input/insert.ts`; the app hand-maintains six matching `Insert ▸` command declarations; the composer keeps a static `FLOWS` record where a parameterized insert would need a bespoke flow. The fixed two-column `TABLE` template is a seventh hard-coded block. Adding a slash insert menu and richer insert surfaces on this shape would create a third entry list and a per-entry flow/overlay path, and each new block would touch the action, the menu, the provider and possibly the overlay.

ADR-099 fixes the interaction constraints this feature must keep: exactly one autocomplete `override` with priority fallthrough, one composer slot app-wide, one write function with one transaction per write (one undo step), document anchors instead of screen coordinates, and a React-free `packages/editor` whose host owns pixels. This decision adds a deep insert module behind those constraints so future entries, prompts and triggers grow the catalogue, not the plumbing.

## Decision

```
slash menu ──┐
Insert ▸   ──┼── invokeInsert ── INSERT_CATALOGUE + prompt descriptors
future +   ──┘                         │
                                generic composer prompt host (overlay)
placeholder ── shared gating predicate (live-preview decoration only)
```

**One insert module, one catalogue.** `packages/editor/src/insert/` is a deep module whose public interface is the existing `@workspace/editor/insert` subpath: `INSERT_CATALOGUE`, `insertMenuEntries()`, `invokeInsert(view, entryId, invocation)` and the descriptor/invocation types. `packages/editor/src/index.ts` (the root barrel) is unchanged.

`INSERT_CATALOGUE` is one ordered array of `InsertEntry` descriptors; it is the single source of truth for every surface. An entry declares:

- identity and search fields: `id`, `label`, `aliases`, `icon` (a name in the shared glyph registry);
- section placements: `groups: ("basic" | "common")[]` — order within a section follows catalogue order, and an entry may appear in more than one section when a surface needs it (Task lives only in Basic; Common carries Image and Table);
- optional context-menu metadata: `menu: { order, label?, separatorBefore? }`; the six current `Insert ▸` rows carry it, every other entry does not;
- optional `prompt` descriptor (data for a generic prompt step, not a flow);
- optional `requires` host capabilities;
- a pure `recipe(ctx)` returning an `InsertRecipe` (`block`, `inline`, `line` transform, or explicit `changes`) using `{ invocation, answer, capabilities }`. A recipe never receives the view and never dispatches.

Static code is the only catalogue source for now. The descriptor shape is already the future facet/plugin extension point; no registry or plugin API is introduced until a real second contributor exists.

**One engine, one seam.** `invokeInsert` is the one seam every trigger calls. `InsertInvocation` is `{ kind: "slash", token: { from, to } }` or `{ kind: "menu" }`; a future trigger (such as the deferred `+` gutter button) adds a kind without touching entries. The engine owns:

- **Gating.** A valid slash token is the rightmost `/` at line start or immediately after whitespace, never mid-word; the query runs from that `/` to the caret on the same line (spaces stay in the query). Triggering, filtering and placeholder display are disabled during IME composition (`view.composing`), with a non-empty or multiple selection, while a composer step is open, and inside frontmatter, fenced code blocks, math blocks, inline code, HTML blocks and table cells. The slash menu is active in `live` and `source` render modes and never in `reading`; the placeholder is `live` only. Region checks reuse the existing syntax/frontmatter/table predicates rather than new regexes.
- **Placement.** On a bare line (only block markers and the token) a slash block insert replaces the existing block marker + token with the new block. When real text precedes the token, the token is removed, the existing line stays intact, and the new block begins on the next line below — text is never split. Inline/action entries (Link, Footnote, Text) act at the token in place; Text strips block markers + token to leave a paragraph. A `menu` invocation keeps today's append semantics at the caret/line end, adding a blank-line gap when the line already has content (an empty line receives the block directly). Container prefixes (`> `, list indentation) are reapplied through the existing container-prefix helper.
- **Commit.** Every recipe compiles to one neutral `applyWrite` plan: one dispatch, one transaction, one undo step, `expect` verified against the live document in the same synchronous task. A stale async prompt or image write is rejected, never applied to the wrong text. Direct `view.dispatch` in entries and `addToHistory.of(false)` are forbidden.
- **Entry behaviour.** H1–H6, numbered/bullet/task lists, code fence, quote, divider, callout and math block emit their Markdown form with the caret where typing continues (after markers, inside empty fences, after the callout marker, after the divider). Link writes `[[` and starts the existing wikilink completion so one pick continues into the existing target/subpath provider. Footnote writes `[^n]` at the token/caret and appends `[^n]: ` at document end using the next number (max existing + 1), caret in the definition. Text emits a paragraph. Image asks the host for a file, saves through the existing paste-image path into `_attachments`, and writes `![[vault-relative-path]]`. Table opens the shared size picker below.
- **Capabilities.** Host callbacks (`pickImage` and the existing `onPasteImage` save) ride an `insertHostFacet` in editor state, seeded from `EditorConfig`; `invokeInsert` therefore needs only the view, entry id and invocation. The editor package stays React-free and owns no picker UI; the app owns the file picker and the save path keeps its existing vault/tree-refresh behaviour.

**Slash menu (presenter).** The menu is an editor-owned DOM presenter over the catalogue, driven by a ViewPlugin and a high-precedence keymap; it does not add a completion source to the autocomplete override, so wikilink/tag completions keep their existing single override (ADR-099 §1) unchanged. The autocomplete provider registry and the wikilink/tag providers move from `composer/` to `suggestions/` and their types are named for suggestions; `composer/` becomes the step host and flows only.

- It opens on the first keystroke after `/` (no completion delay) and re-filters synchronously on every document change. Space is a query character, not a close key.
- Search is a pure `searchInsertEntries(query)` over labels and aliases, reusing the repo's fuzzy matcher moved to `@workspace/utils` (shared with `@workspace/commands`). Unfiltered shows the Basic icon grid (H1–H6, numbered, bullet, task, code, quote, divider, link, callout, math, footnote, text) and the Common labelled list (Image, Table) from the same ordered catalogue. A non-empty query switches to a flat "Filtered results" list. Zero matches close the menu and matching text reopens it; there is no empty-state row. List rows carry a right-aligned Markdown hint, and a footer row names the Esc dismissal.
- The menu is editor-owned DOM in the app's popover language (surface, border, radius, type roles from `--sat-*` tokens, entry glyphs from `createIconSvg`), rendered by a ViewPlugin inside the editor element so the scoped theme reaches it. It is not the stock completion tooltip: that is a one-line list, and restyling it into a sectioned card menu produced squeezed labels and inconsistent rows. Basic grid uses 2D arrow movement; lists wrap on ↑/↓. Hover selects; Enter/Tab, click, or Table's → opens the entry. Esc dismisses and latches the dismissal, leaving literal `/query` editable without reopening for that token until the caret leaves it; Backspace past `/` or the caret leaving the token closes; a new trigger slash starts fresh.
- Activation calls `invokeInsert(view, entry.id, { kind: "slash", token })`. Latch, hover and menu state live in the presenter, not in the catalogue or engine.

**Context menu (presenter).** `editorInsertCommands.tsx` becomes a thin derivation over `insertMenuEntries()`: each entry with `menu` metadata produces its `editor:insert-<id>` command with the metadata's order, label and separator. The six existing commands keep their exact ids, labels, order and separators. Callbacks route through the existing active-view command context to `invokeInsert(view, entry.id, { kind: "menu" })`; the command model is unchanged. An entry with a prompt also declares a picker in its context-menu config: the row renders as a nested flyout (with the submenu chevron) holding the shared grid, and the picked option id reaches the callback as an argument, which `invokeInsert` accepts directly instead of opening the overlay. Adding a menu row to an entry automatically derives its command.

**Placeholder (presenter).** A small CM decoration extension renders "Press / to insert blocks" on the focused empty body line (`line.text.length === 0`) in `live` render mode only, for one line at a time (the main selection's line). It is hidden on non-empty lines, in `source`/`reading`, when the editor is unfocused, during IME composition, and inside excluded regions. It uses the same gating predicate as the engine, is `aria-hidden`, never enters the document, and is styled with tokens only.

**Generic prompt host and the table size picker.** The composer splits into a generic step host (session state, document anchor mapping, single slot, host callbacks, overlay plumbing) and flows (task-metadata, task-insert, highlight-color stay as they are). The host gains a generic prompt client: open one prompt step anchored at a token or caret, resolve it with a chosen value or `null`, and close it. The session stores only serializable step + anchor data (document positions, never screen points); validation/resolution closures live in the plugin for the session lifetime. An entry's `prompt` supplies the step as data — surface, title, options/value and any grid layout metadata.

- `ComposerStepSurface` gains `"grid"`. One shared prompt-grid module (`lib/composerGrid.ts` controller + `components/promptGrid.ts` DOM adapter) renders the generic grid for both the composer overlay and the context-menu flyout, driven by the step's options and layout data (column count, cell ids/labels, default value); it owns the dimension header, selected rectangle, hover, 2D arrow navigation and Enter to commit. Escape cancellation stays with the containing presenter (the composer overlay host key scope or the context menu). The composer overlay is positioned beside the slash menu as the design shows. It imports nothing from the table entry. The composer overlay reconciles its popover in place across rect/highlight republishes and preserves the previous anchor rect across in-session step changes, so the element under the pointer stays mounted [derived: `ComposerOverlay.native.ts` reconciling render + `composerOverlay.ts` step transition].
- The Table entry declares a grid prompt: title "Insert table", 1–8 columns × 1–10 rows as a plain matrix (the first row is the Markdown header row like any other row), default highlight 3 × 3, and a live numeric label in the header (`6 x 4` means six columns by four rows); the cells are generated from the shared constraints, and no dimension caption repeats below the grid.
- **Origin semantics.** A slash invocation keeps the `/table` token in the document while the grid is open. Commit parses `N x M`, builds the Markdown table with the canonical table serializer (header + body rows), replaces the token with slash placement rules, puts the caret in the first header cell, and dispatches one undoable transaction. Esc cancels the prompt and reopens the slash completion at the still-present token (`reopenCompletionOnCancel` → `startCompletion`) filtered to Table selected; a second Esc leaves literal `/table`. A menu invocation opens the same grid as a nested flyout under Insert ▸ Table (hover or keyboard opens it) and picking a size inserts with menu placement (empty line → table on the line; content before → blank-line gap below) in one undoable transaction, with no overlay and no token; a palette invocation opens the grid overlay at the caret instead. Esc closes either with no document change and no slash menu.
- **One composer at a time.** Opening a prompt respects the single slot: an active staged task draft is never silently discarded. Only one insert interaction (slash menu or step overlay) is live at once.
- **Extensibility.** Future parameterized inserts declare a `prompt` descriptor and get the generic host for free where the surface exists; existing list/swatches/calendar surfaces need no new flow. A genuinely new surface costs one generic host view plus one surface variant once. Flows are not migrated to prompts in this change.

**Canonical reuse and deletions.** `applyWrite` / `ComposerWriteSpec` move out of `composer/` to a neutral write module shared by composer, suggestions and insert. `fuzzyMatch` moves to `@workspace/utils`. A pure block-marker module is extracted from `formatting-block.ts` and shared with the insert engine. The engine reuses container prefixes (`containerPrefixAt`/`writeText`), table serialization (`serializeTableSource`), syntax/frontmatter/table region guards, `renderModeFacet`, the glyph registry (`createIconSvg`) and the existing paste-image save path. `packages/editor/src/input/insert.ts` and its fixed `TABLE` template are deleted; tests move under `insert/`; the `./insert` subpath export now points at the new module. Existing `editor:insert-*` command ids are preserved because they are user-visible bindings, not legacy code.

## Invariants

- One catalogue; slash menu, context menu, placeholder gating and future triggers derive from it.
- One `invokeInsert` seam; entries return pure recipes and never dispatch or touch the view.
- Every insert commits through one verified write path: one transaction, one undo step per insert, stale writes rejected by `expect`.
- One autocomplete override; the slash menu is not a completion at all but an editor-owned DOM presenter over the same catalogue and engine.
- Parameterized inserts are prompt descriptors, not bespoke composer flows; prompt sessions hold document positions, never screen coordinates.
- One composer slot; a staged draft is never silently discarded.
- Host capabilities (image picker/save) are injected through editor config/facet; `packages/editor` imports no React and owns no picker UI.
- Placement, gating, container prefixes, footnote numbering, table generation and search live in the insert module, not in presenters.

## Rejected — do not reintroduce

- Evolving `input/insert.ts` helper-by-helper and adding a second/third entry list for slash items or commands.
- A bespoke `table-insert` `ComposerFlow` plus table-specific overlay code; future parameterized entries would copy that pattern.
- A React popover for the slash menu (the presenter stays in the React-free editor package), or any second insert-entry list; using Escape to delete the typed `/query`.
- `addToHistory.of(false)` or multi-dispatch writes that split one insert across undo steps.
- Storing screen coordinates in a prompt session; replacing a non-empty staged composer draft.
- Per-entry UI glyphs or ad hoc colors/fonts outside the token system and shared glyph registry.
- Shipping plugin-authored flows/entries now; the static catalogue plus descriptor is enough until a real contributor seam exists.

## Consequences

- A simple new block costs one `InsertEntry` object; adding it to `Insert ▸` is one `menu` metadata field and its command derives automatically.
- A parameterized insert costs a prompt descriptor plus recipe; a new prompt surface is paid for once, generically.
- A new trigger costs one adapter calling `invokeInsert`; entries are untouched.
- The old hand-written insert helpers, the fixed 2-column table template, the hand-maintained six-command list and the per-flow path for table insertion are deleted rather than carried forward.
- Existing wikilink/tag completions, task composer flows, table model/serializer, paste-image pipeline and command bindings keep working through the shared seams.
- Slash menu and table picker can be verified with headless editor tests for the engine/presenters and a dev-app probe for real focus, IME and overlay positioning.
