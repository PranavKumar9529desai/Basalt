# ADR-0145: Wikilink subpaths share one range resolver with Obsidian-compatible matching

- Status: accepted (2026-12-21; implemented and verified in the Wikilink UX slice)

Wikilink subpaths (`#Heading`, `#^id`, `#H1#H2`, footnotes) are used by click navigation, embed slicing and picker insertion. Today `findSubpathOffset` returns only a start offset using exact normalized-heading matching, while the drawing transclusion loader keeps a separate extractor, so sections, nested heading paths, block ranges and duplicate handling diverge between surfaces.

## Decision

- **One canonical recognizer, not a new one.** The matching/range rules live once in the existing Rust parser/link-key layer (`basalt-types`/`basalt-parser`) as a pure text→subpath result (kind + `{from, to}` range), consumed directly by Rust backlinks/outgoing/metadata-bundle code and by the renderer through the existing `basalt-wasm`/`build:wasm` seam for live dirty buffers. The existing duplicate scanners are folded onto it and reduced to thin adapters (or deleted): TS `preview/subpath.ts` (`findSubpathOffset`), `preview/outline.ts` (`collectNoteOutline` delegates to the existing `scan_outline` recognizer), canvas `drawing/transclusion/loader.ts` (`extractSubpathContent`) and Rust `basalt-vault/src/links.rs` (`heading_line`/`block_line`). No surface keeps a private parser or extractor.
- **Heading matching** follows Obsidian's model: split the subpath on `#` (drop empty components), compare headings after punctuation-stripping normalization (remove the punctuation set including `. , : ; ! ? ( ) [ ] { } / \` and markdown emphasis characters, collapse whitespace, trim, lowercase; hyphens, underscores and apostrophes remain significant). Nested paths require strictly increasing heading levels; a heading section starts at the matched heading (or the first nested heading's start for a chain) and ends at the next heading whose level is `<=` the matched heading's level, or EOF. The first matching chain wins on duplicates. Setext headings count as headings.
- **Block and list matching:** `#^id` matches `[A-Za-z0-9-]` block ids case-insensitively; a list-item block expands across contiguous same-parent list items and their nested children; block slices are de-indented for display and the `^id` marker token is excluded from rendering. Footnote subpaths (`#[^id]`) resolve to the footnote definition with its prefix stripped.
- **Writing headings** uses the companion heading-link cleanup (strip `: # | ^ \ CR LF`, `%%`, `[[`, `]]`; collapse whitespace) for picker insertion, rename rewrites and drag/drop.
- **Navigation:** scroll to the resolved range start, unfold any folded range covering it, and flash the target (reading mode timer ~3 s; edit mode range highlight); retry after render/doc apply rather than treating an unresolved subpath as final. An unresolved subpath opens the note top; an embed shows an unresolved-section fallback.
- **Consumers:** live-preview clicks, reading-mode clicks, open-note ephemeral state, embed slicing, picker heading/block suggestions and link writing all call this resolver. No surface keeps a private parser or extractor.

## Rejected — do not reintroduce

- Exact-text-only heading matching or offset-only returns.
- Separate subpath extractors per surface (embed loader vs navigation vs picker) or a parallel renderer-side resolver beside the Rust canonical recognizer.
- Adding a third outline scanner beside the existing Rust `scan_outline` and TS `collectNoteOutline` (consolidate on the existing Rust recognizer, with live dirty buffer text passed through the existing WASM seam).
- Heading ranges that stop at the next heading of any level (drops subheadings) or include only the heading line.
- Writing raw user-typed heading text into a link without the heading-link cleanup.
