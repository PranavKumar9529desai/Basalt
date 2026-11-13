# Editor ADRs

| ADR                                               | Decision                                                                                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [012](012-editor-decoration-pipeline.md)          |                                                                                                                                            |
| [015](015-frontmatter-engine.md)                  |                                                                                                                                            |
| [016](016-inline-title-rename.md)                 |                                                                                                                                            |
| [019](019-html-rendering-in-markdown.md)          |                                                                                                                                            |
| [024](024-pdf-export-snapshot-reading-mode.md)    |                                                                                                                                            |
| [026](026-syntax-registry.md)                     |                                                                                                                                            |
| [027](027-embed-rendering.md)                     | Superseded stub: real-media embeds; the loopback server is replaced by `asset://`                                                          |
| [032](032-mermaid-math-rendering.md)              |                                                                                                                                            |
| [033](033-editor-typing-latency-optimization.md)  |                                                                                                                                            |
| [034](034-zero-ast-parser-simd-optimization.md)   |                                                                                                                                            |
| [047](047-paste-cleaning-format-paste.md)         |                                                                                                                                            |
| [066](066-multi-pane-document-synchronization.md) |                                                                                                                                            |
| [085](085-window-scoped-editor-presentation.md)   | Window-scoped editor presentation (supersedes ADR-012 rule 3 / ADR-033 lazy rows)                                                          |
| [086](086-inline-fold-indicators.md)              | Inline fold indicators, atomic folded ranges, document-wide fold commands                                                                  |
| [098](098-block-widget-host.md)                   | Block widget host: host-owned lifecycle, one capability bundle, no module-level registries                                                 |
| [099](099-composer-surfaces.md)                   | Composer surfaces: completion for text, overlay for structure, one write function                                                          |
| [102](102-highlight-setext-guard.md)              | `==` is never a setext underline; Enter commits a stranded closing run on the current line                                                 |
| [103](103-multiline-highlights.md)                | Multi-line `==` highlights: paragraph-scoped pairing, gap-scan parity, one mark + one collapsed closer line, continuous band with end caps |
| [104](104-single-markdown-renderer.md)            | One markdown renderer: CM pipeline for editable surfaces, inline-only `markdown/` for table cells, callouts as line-decorated blocks       |
