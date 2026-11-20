# Single renderer

- Status: accepted

Basalt has one Markdown renderer. `Reading.tsx` (1035 lines of React JSX) and `reading.css` (400 lines) are deleted; the same CM6 `livePreviewField` + block-widget decoration engine renders both edit and reading mode. The grammar and live-preview decorations live in a shared extension set outside the mode `Compartment`; `readingModeExtras(config)` swaps in the read-only slice (`EditorState.readOnly.of(true)`, `EditorView.editable.of(false)`, rich block widgets, executing DQL, resolved media embeds, reading link handler). The `EditorView` is never recreated or hidden on toggle, so scroll position, undo history and cursor survive automatically — no scroll-ratio capture, no host CSS `invisible pointer-events-none` toggle, no separate reading theme.

`readingExtensions(config)` is the full read-only stack used by the mode compartment and reused by search's `PreviewPane` and PDF export (`features/export/lib/pdf.ts`); those callers add their own explicit read-only flags. `embedMediaPlugin` (`input/embed-media.ts`) resolves `![[file]]` to `<img>/<audio>/<video>/<iframe>` through an injected `resolveAssetFacet`. `readingLinkHandler()` delegates clicks on `.cm-content` for `.cm-live-wikilink`, `<a>` and `.cm-table-link[data-name]`, slicing wikilink targets from the syntax tree so `[[`/`]]` never reach lookup. `resolveAssetFacet` follows the existing `runQueryFacet`/`openLinkFacet` injection pattern. Search preview parity: `features/search/components/PreviewView/` switched from `previewExtensions()` to `readingExtensions()`, and the shell injects a `PreviewDeps` bag so `features/search/` stays downward-only; the pane keeps its read-only flags, match-line decorations, line windowing and LRU parse cache.

**Invariants:**
- One rendering pipeline for all Markdown features; every feature (tables, embeds, DQL, callouts, frontmatter, math, Mermaid) is implemented once and fixed once.
- No second parser or HTML serializer for reading/export; typography comes from the shared CM6 theme stack.
- Task checkbox toggling in reading mode dispatches a transaction that overrides `readOnly` for that click, toggles `[x]`/`[ ]`, then returns to read-only (Obsidian parity). The interactive frontmatter Properties widget renders read-only in reading mode; property edits happen in edit mode.
- Reading mode gains CM6 viewport virtualization; the old 5,000-line unwindowed React tree is gone.

**Verification:** lint + `tsc --noEmit` clean; toggling edit↔reading on notes with frontmatter, tables, code blocks, DQL, embeds, wikilinks, callouts and HTML blocks preserves scroll and produces no broken imports; large notes (500+ lines) render without jank.

**Rejected — do not reintroduce:** a second React reading renderer, a scroll-ratio sync hack, a host CSS hide/show toggle, or a reading-mode-specific typography stylesheet. Phase 8 (search preview parity) and phases 1–7 are all implemented; no separate reading surface remains.
