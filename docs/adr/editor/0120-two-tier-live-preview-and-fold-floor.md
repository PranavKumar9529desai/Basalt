# Two-tier Live Preview and O(1) fold floor

- Status: accepted (amends [ADR-0012](./0012-editor-performance.md))
- Cost claims: yes
- Verification archive: docs/benchmarks/2026-11-27-editor-perf-after/

ADR-0012 originally fused inline marks, concealments, line classes, and block widgets into a single `StateField` and scanned full fold ranges for visible lines. On 1 MB notes against a 25k vault, synchronous `StateField` rebuilds, `[min, max]` window collapsing, unbounded query widget DOM (`+475k` nodes), and EOF-scanning fold indicators pushed `base:1MB` dispatch to 34.10 ms and `full:1MB` typing to 386–1,417 ms.

We split Live Preview into two layers and bound both the base floor and widget DOM: (1) inline marks, concealments, and line classes run in a `ViewPlugin` iterating each `view.visibleRanges` segment individually (mapping on `composing`, pointer drag, or incomplete parse, and skipping recomputation when only non-line-changing selection state moves); (2) `block: true` widgets stay in a `StateField` using a 20 ms `ensureSyntaxTree` lookahead (`viewport.to + 2000`), mapping on parse miss/composition/drag, reusing widget instances by content, and rendering fixed-height loading placeholders for unparsed blocks; (3) interactive `tasks` and `dql` block widgets render a bounded row window (`<= 100` rows, full output only in `document` export mode) and coalesce `ResizeObserver` measure requests per frame; (4) fold indicators use an O(1) 1–2 line foldability probe (resolving exact fold ends lazily on click/command) while keeping primary cursor/selection rendering native (`drawSelection` for secondary ranges only) and omitting `highlightSpecialChars` from the base stack.

## Consequences

- Typing dispatch stays under `< 2 ms` p95 (and `< 4 ms` on block edits) up to 1 MB+ notes without sacrificing single-grammar Lezer precision.
- Scrolling across newly visible regions re-evaluates only visible inline segments and uncached blocks while preserving live widget instances across builds.
