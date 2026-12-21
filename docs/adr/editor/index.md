# Editor ADRs

| ADR | Decision |
| --- | --- |
| [0012](0012-editor-performance.md) | One transaction / one fused window-scoped decoration pass; SIMD zero-AST scanner, atomic folds, sub-4ms typing at 100 KB |
| [0015](0015-frontmatter-engine.md) | Frontmatter is a typed Rust model with UTF-16 spans, WASM keystroke parse, surgical edits and an inline Properties widget |
| [0016](0016-document-identity.md) | Stem is authoritative; scroller-injected inline title, Rust-owned atomic rename, path-keyed single-flight saves across panes |
| [0024](0024-pdf-export.md) | PDF is a print snapshot of the same read-only CM6 renderer; stylesheet controls chrome only |
| [0026](0026-syntax-registry.md) | One Lezer grammar with one manifest per Basalt syntax and fixture-enforced coverage; embed collision fixed at the parser |
| [0099](0099-interaction-surfaces.md) | Composer = completion for text + overlay for structure, one verified write; host-owned block widget lifecycle, one capability bundle |
| [0103](0103-highlight-syntax.md) | Emoji-color highlights, paragraph-scoped multi-line pairing, one gap-scan parity rule, `==` setext guard and closing-run Enter |
| [0104](0104-markdown-rendering.md) | One CM renderer + inline-only table renderer; DOMPurify at the render sink, `widget://` sandboxed HTML, lazy Mermaid/KaTeX |
| [0105](0105-paste-handling.md) | Host clipboard read, pure Rust four-lane conversion, advisory provenance, plain-text-first one-undo contract, Turndown deleted |
| [0120](0120-two-tier-live-preview-and-fold-floor.md) | Two-tier Live Preview (`ViewPlugin` inline + `StateField` blocks), bounded query row windows, O(1) foldability probe, native primary caret |
| [0122](0122-cached-preview-decorations.md) | Cached inline/block decoration sets mapped through edits; rebuild on real tree/style/viewport/coverage invalidation; amends 0120's per-keystroke lookahead |
| [0123](0123-viewport-bounded-syntax-parse.md) | Keystroke parse stops just inside the viewport; measure phase advances it; native single Lezer grammar retained; supersedes the #159 deferral |
| [0133](0133-note-open-paint-isolation-and-state-cache.md) | Post-paint dock/stats deferral, 3-doc hot state LRU + 20-entry history ring, 64 KB body cache cap, single-pass tab restore |
| [0137](0137-prose-content-scope.md) | One `.sat-prose` content recipe with zero-specificity defaults; HTML block, table and reading code card opt in; widget themes own chrome only; kernel owns the measured frame, shell classes ride on it |
| [0141](0141-insert-menu.md) | One insert catalogue + `invokeInsert` engine behind thin slash-menu/context-menu/placeholder presenters; generic prompt host with grid surface for the shared table size picker; unused insert helpers deleted |
| [0142](0142-marquee-and-widget-selection.md) | Hybrid text-origin drag backed by CodeMirror's raw Markdown range; focus-gated universal widget selection overlay, no external-selection unfolding, Live Preview v1 (amended by 0146; empty-space marquee removed) |
| [0144](0144-note-embeds-nested-reading-surface.md) | Note embeds render through a nested read-only reading surface with shared section slicing, raw-above-rendered beside-source editing (click-to-select amended by 0146), session-local fold, cycle/depth guard and live revision cache |
| [0145](0145-wikilink-subpath-range-resolver.md) | One shared subpath range resolver for navigation, embeds and picker with Obsidian-compatible heading normalization, nested heading levels, block/list ranges and footnotes |
| [0146](0146-embed-reveal-object-focus-and-edit-sessions.md) | Two-class `caret reveal` vs `explicit reveal`, parallel `object focus` for always-inline `image embed`s, unified `edit session` with interior click-to-select, floating height-reserved image preview and strict popup-first keymap precedence |
