# PDF export

> **Amended (Stage 4, [ADR-0151](../ui-layout/0151-vanilla-ui-signals-basalt-view.md)):**
> export UI is native imperative DOM
> (`features/export/components/ExportDialog.native.ts`, `mountExportDialog`)
> backed by the injected `SignalStore` from `features/export/store.ts`
> (`createExportStore`). There is no `useExportStore` hook or `ExportDialog.tsx`
> React component; commands live in `features/export/lib/commands.ts`
> (`exportCommandDeclarations`). The print-snapshot renderer, stylesheet limits,
> and accepted costs below stand.

- Status: accepted

A PDF export is a styled snapshot of the reading-mode renderer, not a re-parse of Markdown source. `renderAndPrint()` builds a hidden `#export-preview-container`, constructs `EditorState` from the **same** `readingExtensions()` stack used by reading mode plus `readOnly`/`editable(false)` and an auto-height/transparent print theme, mounts a real `EditorView` so block widgets resolve for real (DQL executes through `basalt-tables`, embeds resolve through `resolveAsset`, frontmatter renders as Properties, tables and HTML render as typed blocks), then lays that DOM out for paper with the browser print pipeline. No `basalt-export` Rust crate and no `basalt-parser::process_markdown`: re-parsing would reintroduce a second renderer and break the invariant.

**Invariant:** content is identical by construction. Because export renders through the stack the user already reads with, anything correct in reading mode is automatically correct in the PDF — new Markdown widgets (math, Mermaid, future DQL) appear for free and there is no per-feature export work or parallel pipeline to keep in sync. Dynamic blocks (DQL, embeds, frontmatter) are the differentiator no source-reparsing tool offers.

The print stylesheet is a thin chrome overlay on the reading-mode DOM, never a re-typesetter. It controls page size + margins (`@page` A4/Letter/Legal) and orientation, a font-size scaler (`--sat-font-prose`), the theme (an `includeTheme` toggle with a plain `#000`/`#fff` `@media print` reset, because `--sat-*` surface colors do not read as a clean document), include toggles (properties/images/tables/code) via `detectFeatures()`, `@media print` visibility swap onto the container, and `.cm-*` auto-height/transparent overrides. It must never touch paragraph text or ordering, Markdown semantics, DQL table content/rows, or callout/code structure.

Code lives in `features/export` (own layer): `commands.ts` (`export:note` grabs active CM state + H1 name), `store.ts` (`useExportStore`), `types.ts` (`ExportOptions`, `PageSize`, `PageOrientation`, `ContentFeatures`), `lib/pdf.ts`, `components/ExportDialog.tsx`. The shell injects the reading-mode `PreviewDeps` into the dialog; export never imports another feature directly and stays downward-only.

**Accepted costs:** page breaks are the one real divergence (v1 uses browser-print defaults with `@page` margins, no `break-inside` tuning); DQL and embeds get a fixed 500 ms settle wait before `window.print()`, so a very slow block could print stale; ligatures/hyphenation/widow control are browser-print limits. A future Typst tier is possible only if it consumes resolved content, never source.

**Deferred / non-goals:** graph→image rasterization (graph is a live leaf, not a PDF image), a paginated in-dialog WYSIWYG preview, batch/folder export, ToC manifests, vault-file templates (`.pdf-templates/<name>/template + css`), plugin-host export extension points, and any second Markdown→HTML/AST engine for the PDF.

**Rejected — do not reintroduce:** Pandoc/Typst/markdown-it/pulldown-cmark re-parsing of source for export (the entire ecosystem's divergence and missing-dynamic-content failure), and a second renderer or duplicated render logic for print.
