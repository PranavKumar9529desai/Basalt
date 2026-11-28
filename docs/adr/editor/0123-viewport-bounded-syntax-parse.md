# Viewport-bounded syntax parse

- Status: accepted (amends [ADR-0122](./0122-cached-preview-decorations.md); supersedes the viewport-scoped-parsing deferral in issue #159)
- Cost claims: yes
- Verification archive: docs/benchmarks/2026-11-28-stage2-viewport-parse/

Stage 1 removed Basalt's forced parse and cached the preview decorations. Repeated 25k runs in `docs/benchmarks/2026-11-28-stage1-isolation/` left both gates unmet and showed where the remaining time goes: `base:1MB` dispatch p95 is 10.00–24.20 ms with `builds/key = 0`, `ranges/key = 0` and `docBytes/key = 0`, while 100 KB base is ~3.3 ms and `+syntax:1MB` matches base. The `base` extension group already installs the native Lezer Markdown grammar, so the cost is CodeMirror's incremental parse on each document change, not preview work.

CodeMirror's `LanguageState.apply` calls `work(20, upto)` on every document change. `ParseContext.changes` discards the tree, keeps only fragments, and sets `treeLen` to zero, so `upto` resolves to the viewport end. Typing near the end of a large note therefore reparses the document prefix up to the viewport end inside dispatch. With fragments that walk is still proportional to the parsed prefix, and it is the floor Stage 1 could not remove.

This change wraps the parser installed on the top-level Markdown language. For parses started from CodeMirror's parse context with a viewport beginning after position zero, the wrapper bounds `stopAt` to `viewport.from + 2000`. The prefix is served by the existing incremental fragments; the expensive inline parse of the visible window happens in the measure phase that ADR-0122 already owns, with its explicit rebuild effect and guaranteed re-parse trigger. Parses started outside that context, and parses for which `ensureSyntaxTree` has set the viewport to begin at zero, keep their original stop position, so full-document commands, export and fixtures retain complete trees.

The native single Lezer grammar is unchanged: the wrapper delegates to the same parser and preserves absolute tree positions. The exclusions in issue #142, ADR-0012 and ADR-0026 against a second rendering parser, a stream bridge or a Rust/WASM replacement still hold. Only the deferral of viewport-scoped parsing in issue #159 is superseded, because the measured evidence now justifies it.

## Consequences

- Keystroke dispatch no longer pays for parsing the visible window; the tree frontier stops 2000 characters past the viewport start, or at the document end for short documents, until the measure phase advances it. A viewport extending further than that is only partly covered during dispatch.
- Consumers that read `syntaxTree(state)` directly can observe a shorter tree after an ordinary edit. Consumers needing a position beyond the frontier use `ensureSyntaxTree`, which remains unbounded, or read through the preview engine's existing partial-tree handling.
- The tree keeps absolute document positions. There is no second tree cache, no range-offset shim and no change to the decoration cache owner from ADR-0122.
- Cost claims are validated only by repeated packaged 25k runs in a new archive folder. No archived number is edited and no gate is weakened.
