# ADR-022: Single-Renderer Architecture — Unify Edit and Reading Modes

**Decision (TL;DR):** Single renderer: one CM6 view unifies edit and reading modes

**Status:** Accepted
**Date:** 2026-09-03
**Last updated:** 2026-09-04
**Extends:** ADR-011 (registry-driven workbench), ADR-012 (editor decoration pipeline), ADR-015 (frontmatter engine)

## Context

Basalt has two independent markdown rendering pipelines:

| Mode    | Engine                                       | DOM                          | Code                              |
| ------- | -------------------------------------------- | ---------------------------- | --------------------------------- |
| Edit    | CM6 `livePreviewField` + block-widget system | CM viewport (virtualized)    | ~2000 lines in `packages/editor/` |
| Reading | `Reading.tsx` — Lezer parse → React JSX      | Full React tree (unwindowed) | 1035 lines + 400 lines CSS        |

Every markdown feature (tables, embeds, DQL, callouts, frontmatter, code
highlighting) needs **two implementations**. Bug fixes must be applied twice.
Reading mode commits thousands of React nodes with no virtualization — a
5,000-line note renders every block as a React element at once.

The CM6 block-widget system (ADR-015) already handles tables, HTML blocks,
frontmatter, DQL queries, callouts, and inline formatting as decorations that
render rich content when the cursor is off the block. In reading mode there is
no cursor, so every widget renders rich by default — the infrastructure is
already there.

**Precedent:** `PreviewPane.tsx` (search results) already uses a read-only CM6
view with `previewExtensions()` + `EditorState.readOnly.of(true)` +
`EditorView.editable.of(false)`. This proves the pattern works.

Obsidian maintains two renderers for historical reasons (CM5 → CM6 migration
left the old markdown-it Preview pipeline in place for plugin compat). Basalt
has no such legacy — we can unify from the start.

## Decision

Replace `Reading.tsx` with CM6 in reading mode. The same `livePreviewField` +
block-widget decoration engine renders both modes. Reading mode runs the
grammar + live preview in a shared extension set (present in both modes) and
swaps a mode-specific set over a CM6 `Compartment` giving read-only behavior:

- `EditorState.readOnly.of(true)` + `EditorView.editable.of(false)`
- all block widgets rendering rich content (no cursor to reveal raw source)
- executing DQL blocks, resolved media embeds, and link-click navigation

The `EditorView` is never recreated — scroll position, undo history, and
cursor survive the toggle automatically.

### New components

1. **`readingExtensions(config)`** (`packages/editor/src/editor.ts`) — the full
   read-only extension stack: the markdown grammar, live-preview decorations,
   the frontmatter block widget, common block widgets (tables, DQL, HTML),
   embed media resolution, and the reading link handler. Used by
   `features/search` `PreviewPane` (with explicit `readOnly`.of(true) +
   `editable`.of(false) added by the caller) and by `features/export`
   `pdf.ts` for print snapshots.

2. **`readingModeExtras(config)`** — the reading-only slice used inside the
   mode compartment: block widgets (reading config), `embedMediaPlugin`,
   `readingLinkHandler()`, `renderModeReading`, and the `readOnly`/`editable`
   flags. The shared grammar + live-preview extensions live outside the
   compartment (`sharedExtensions` in `EditorController`).

3. **`embedMediaPlugin`** (`packages/editor/src/input/embed-media.ts`) — a
   ViewPlugin (`embed-media.ts`, ADR-027 Part C + reading-mode path) that
   resolves `![[file]]` to actual `<img>/<audio>/<video>/<iframe>` via a
   `resolveAssetFacet`.

4. **`readingLinkHandler()`** — a ViewPlugin returned as
   `EditorView.domEventHandlers` (defined inline in `editor.ts`); event
   delegation on `.cm-content` navigates `.cm-live-wikilink`, `<a>`, and
   `.cm-table-link[data-name]` via `openLinkFacet` / `openExternalLinkFacet`.
   Wikilink targets are sliced from the syntax tree so the `[[`/`]]` brackets
   never reach the lookup (ADR-027 Part D).

5. **`resolveAssetFacet`** (`packages/editor/src/types.ts`) — CM6 Facet
   injected by the feature layer, following the same pattern as `runQueryFacet`
   and `openLinkFacet`.

### Removed components

- `Reading.tsx` (1035 lines)
- `reading.css` (400 lines) — typography migrates to CM6 themes

### Mode switch mechanism

```
EditorController
  ├── modeCompartment: Compartment
  ├── sharedExtensions: Extension[]   (grammar + syntax + live preview)
  └── editExtensions: Extension[]     (input + suggestions + links + block widgets)

modeCompartment.of(editExtensions)                    → edit mode
modeCompartment.reconfigure(readingModeExtras({...})) → reading mode
```

The `EditorView` is never hidden or destroyed (see
`apps/desktop/src/renderer/features/editor/lib/controller/controller.ts` — `setMode()`
dispatches `modeCompartment.reconfigure` with `readingModeExtras`). The
`<Reading>` React component is never mounted. One CM6 view, two extension
configurations.

## Consequences

### Simpler

- One rendering pipeline for all markdown features
- Bug fixes applied once
- New features (math, mermaid, etc.) implemented once in the block-widget system
- Scroll position preserved automatically (no ratio capture/restore hack)
- Reading mode gains CM6 viewport virtualization (no unwindowed React tree)

### Removed

- `Reading.tsx` — 1035 lines of independent React rendering
- `reading.css` — 400 lines of duplicated typography
- Scroll ratio manual sync between modes
- Host CSS hide/show toggle (`invisible pointer-events-none`)

### Risks

1. **Task checkbox toggling** — In reading mode, should clicking a checkbox
   toggle it? Obsidian allows this. The implementation dispatches a transaction
   that overrides `readOnly` for the specific click, toggles the `[x]`/`[ ]`,
   then returns to read-only.

2. **Frontmatter editing** — In reading mode the interactive frontmatter widget
   (property editing, tag picker) renders the full Properties panel but is
   read-only (`EditorState.readOnly` + `EditorView.editable(false)`), same as
   the editor. Any property edits happen in edit mode.

## Phased implementation

### Phase 1: `readingExtensions()` + `resolveAssetFacet`

Add to `packages/editor/src/editor.ts`. Extends the live-preview stack with
DQL widgets, embed media, and link handling. Export `resolveAssetFacet` from
`packages/editor/src/index.ts`. The full `readingModeExtras` variants are
defined alongside so the mode compartment can swap edit ↔ reading.

### Phase 2: Embed media ViewPlugin

`packages/editor/src/input/embed-media.ts` exposes `embedMediaPlugin`. Scans
for `![[target]]` WikiLink nodes, resolves via `resolveAssetFacet`, renders
`<img>/<audio>/<video>/<iframe>` widgets.

### Phase 3: Reading link handler

`readingLinkHandler()` is defined inline in `packages/editor/src/editor.ts`
(a `ViewPlugin` via `EditorView.domEventHandlers`). Event delegation on
`.cm-content` for clicks on `.cm-live-wikilink`, `<a>` elements, and
`.cm-table-link[data-name]` table-cell widgets.

### Phase 4: `modeCompartment` in EditorController

Add a `Compartment` to `EditorController` that holds mode-specific extensions.
Add `setMode(mode)` method. `EditorView.tsx` calls `setMode()` on
`tab.viewMode` change instead of mounting `<Reading>`.

### Phase 5: Rewrite `EditorView.tsx`

Remove the Host CSS toggle, the `<Reading>` mount, and the scroll ratio hack.
Call `controller.setMode(tab.viewMode)` via `useEffect`.

### Phase 6: Delete `Reading.tsx` + `reading.css`

Remove the files. Reading-mode typography carries over through the shared CM6
theme stack (`BASE_EDITOR_THEME` / `editor.css`) — no separate reading theme
exists.

### Phase 7: Verification

- `bun run lint && bunx tsc --noEmit` clean
- Toggle edit↔reading on notes with: frontmatter, tables, code blocks, DQL
  queries, embeds, wikilinks, callouts, HTML blocks
- Scroll position preserved on toggle
- Large notes (500+ lines) render without jank in reading mode
- No broken imports from deleted files

### Phase 8: Search preview parity (implemented)

The search-result preview (`apps/desktop/src/renderer/features/search/components/PreviewView/`)
switched from `previewExtensions()` (dim-mode frontmatter, no DQL/embed/link
extras) to `readingExtensions()` so it renders with **full reading-mode
parity**: the interactive frontmatter Properties panel, executing DQL blocks,
resolved embeds, and clickable wikilinks.

The reading-mode deps (`parseFrontmatter`, `runQuery`, `resolveAsset`,
`onOpenLink`) are injected by the shell (`app-shell/Shell.tsx`) via a
`PreviewDeps` bag defined in `features/search/types.ts` — keeping
`features/search/` downward-only (it never imports another feature). The
`PreviewPane` keeps its read-only flags, match-line decorations, line windowing,
and LRU parse cache.

## Completion

All phases 1–8 are implemented. `Reading.tsx` and `reading.css` are deleted;
a single CM6 view renders both edit and reading modes (mode switch via the
`modeCompartment` in `EditorController`), and read-only surfaces (search
preview) reuse the same `readingExtensions()` stack.
