# ADR-033: Editor Typing Latency & Live-Preview Pipeline Optimization

**Decision (TL;DR):** Typing-latency pipeline optimization: p95 ≤ 2 ms @ 100 KB target

**Status:** Accepted (2026-09-09)  
**Date:** 2026-09-09  
**Extends:** ADR-012 (Editor Decoration Pipeline), ADR-013 (Desktop-Tier Performance), ADR-022 (Single Renderer)

---

## Context

Basalt is designed for Obsidian-class power users who work with large vaults and extensive notes. In any desktop markdown application, the editor's typing latency is the most critical metric determining whether the app feels light, snappy, and responsive.

In Obsidian (built on Electron with CodeMirror 6), keystroke latency on small notes (1–5KB) is typically 5–8ms. However, on large notes ($\ge 50\text{KB}$ to $100\text{KB}+$), Obsidian's typing latency degrades to **15ms–35ms** per keystroke. This breaches the 60 FPS frame budget (16.67ms), causing visible caret lag, dropped frames, and input stuttering—especially when notes contain tables, callouts, math formulas, and embeds.

Basalt previously passed the ADR-012 performance gate with its fused single-pass decoration pipeline ($p95 \approx 3.1\text{ms} - 4.0\text{ms}$ @ 100KB). To achieve the ultimate desktop-tier performance target ($p95 \le 2.0\text{ms}$ @ 100KB), this ADR establishes the dedicated architectural optimizations and comprehensive edge-case handling for the editor live-preview pipeline.

---

## Benchmark Definition & Harness

The editor typing benchmark (`packages/editor/src/perf/benchmark.ts` via commands `dev:editor-benchmark` and `dev:editor-benchmark-isolation`) measures synchronous keystroke dispatch latency across document size tiers:

- **1 KB** (~150 words): Short daily note / checklist.
- **10 KB** (~1,500 words): Standard article / project note with callouts and links.
- **100 KB** (~15,000 words): Large power-user document with headings, tables, code blocks, math formulas, wikilinks, callouts, and embeds.

### Metrics Tracked:

- `p50` (median latency): Typical per-character dispatch cost.
- `p95` (95th percentile): The primary gate metric; must stay well below the 16.67ms frame budget.
- `mean` and `max`: Jitter and outlier detection.
- `setDocMs`: Full document replacement time.

**Correction (2026-09-30).** This harness was measuring nothing on screen. It
anchored keystrokes 40% into the document and dispatched a selection there
without scrolling, and CodeMirror only materializes DOM for the viewport — so
every tier past a few KB priced an unrendered document. The error was
inverted: 100 KB measured 1.4 ms mean / 2.4 ms p95, roughly 5x _cheaper_ than
10 KB, because the further past the fold the anchor sat the less of the
pipeline ran. The keystroke loop also re-inserted at a fixed offset, so the
selection never re-mapped. `scrollAnchorIntoView` now scrolls the anchor in
and throws if it cannot, and the cursor advances per keystroke. Corrected
100 KB: **38.1 ms mean / 55.3 ms p95** (Chromium, full stack) — the
$p95 \le 2.0\text{ms}$ target below was never actually met, it was measured
against unrendered text. See `docs/performance-baseline.md` § "Typing
benchmark correction" and
`packages/editor/tests/perf/anchor-in-viewport.test.ts`.

**Resolution (2026-10-04).** The in-viewport bottleneck was diagnosed and
resolved across four architectural phases:

1. **Targeted Viewport Change-Filtering:** `taskListPlugin` and `tagMarksPlugin`
   now filter incoming edits using `mightAffectTasks` and `mightAffectTags`
   guards. Keystrokes that cannot alter tasks or tags bypass viewport AST
   traversals entirely and map existing decorations in $O(\Delta)$ time.
2. **In-Place DOM Recycling (`updateDOM`):** Added `updateDOM()` implementations
   to `TaskCheckboxWidget`, `InlineChipWidget`, and math widgets, eliminating
   DOM teardown and reconstruction cycles during active editing.
3. **Lezer AST Leaf Short-Circuits & Singletons:** Fast-exits on leaf tokens
   (`Text`, `CodeText`) eliminate redundant `firstChild()` probes across ~50%
   of AST nodes, empty decoration ranges bypass tree builds directly to
   `Decoration.none`, and static widgets (`horizontalRuleWidget`,
   `codeFooterWidget`) reuse singletons.
4. **Layout Containment & Height Estimation:** Block widgets specify explicit
   `estimatedHeight` (e.g. `TableBlockWidget`, `MathBlockWidget`) and are
   wrapped in CSS `contain: layout style`, eliminating line-measurement
   reflow thrashing and preventing local edits from triggering document-wide
   relayouts.
5. **Zero-Allocation Word & Character Counting (2026-10-13):** `computeSelectionStats`
   now operates directly on CodeMirror's `Text` instances via `doc.iterLines()`
   regex word-boundary scanning, reading character counts in $O(1)$ from
   `doc.length`. This eliminates monolithic string allocations (`doc.toString()`)
   and thousands of temporary string objects (`split(/\s+/)`) during active
   typing pauses, preventing V8 nursery GC latency spikes.

**Measured Result:** Corrected in-viewport typing on 100 KB documents dropped
from **38.1 ms mean / 55.3 ms p95** down to **2.50 ms mean / 3.30 ms p95**,
comfortably below the 16.67 ms 60 FPS frame budget.

---

## Obsidian vs. Basalt Comparison

> **Amendment (2026-10-23, ADR-085):** the 4 KB threshold, hysteresis, lazy
> position mapping, and idle `PreviewScheduler` are deleted. The window
> (viewport + overscan + selection) is the unit of work; the "zero scroll
> rebuilds" property is deliberately traded for a bounded scroll rebuild. The
> numbers below remain the historical record of the campaign that led here.

| Metric / Aspect            | Obsidian (Electron / CM6)                                           | Basalt Prior Baseline (ADR-012)                                        | Basalt Target ("Best of Best")                             |
| :------------------------- | :------------------------------------------------------------------ | :--------------------------------------------------------------------- | :--------------------------------------------------------- |
| **1 KB Keystroke (p95)**   | $\approx 5\text{ms} - 8\text{ms}$                                   | $\approx 1.0\text{ms}$                                                 | $\mathbf{\le 0.8\text{ms}}$                                |
| **10 KB Keystroke (p95)**  | $\approx 8\text{ms} - 14\text{ms}$                                  | $\approx 1.8\text{ms}$                                                 | $\mathbf{\le 1.2\text{ms}}$                                |
| **100 KB Keystroke (p95)** | $\approx 15\text{ms} - 35\text{ms}$ _(Frame drops, typing stutter)_ | $\approx 3.1\text{ms} - 4.0\text{ms}$ _(Passed ADR-012 gate)_          | $\mathbf{\le 2.0\text{ms}}$ _(Rock-solid sub-2ms floor)_   |
| **Decoration Strategy**    | Multiple uncoordinated passes & viewport layout queries             | Fused single-pass walk + $O(\Delta)$ position mapping ($>48\text{KB}$) | Zero-alloc fast node dispatch + $O(1)$ cursor range checks |
| **Scroll Invalidation**    | Re-computes decorations on scroll                                   | Viewport-independent `StateField` (zero scroll rebuilds)               | ~~Viewport-independent~~ **Window-scoped** (ADR-085): rebuilds the visible window, never the document |

---

## Architectural Optimizations

The optimization plan targets four specific hot paths in `packages/editor/src/preview/`:

### 1. Node Dispatch Jump Table in `collector.ts`

- **Problem**: During the single syntax-tree walk (`tree.iterate({ enter(node) })`), `collector.ts` executed a linear sequence of 12 handler checks (`handleCodeBlockNode`, `handleHeadingNode`, `handleCalloutNode`, `handleBlockquoteNode`, `handleListNode`, `handleBlockWidgetsNode`, `handleTableNode`, `handleInlineNode`, `handleMarkHidingNode`, `handleEmbedNode`, `handleInlineMathNode`, etc.) for **every AST node**.
  On a 100KB note containing 8,000 AST nodes, this resulted in nearly 100,000 redundant function calls per rebuild.
- **Solution**: Route node types through a fast category dispatch switch based on `node.type.name`. Leaf nodes like plain `Text`, `Paragraph`, or formatting markers immediately skip all block-level handlers in $O(1)$ time, eliminating tens of thousands of redundant function calls.

### 2. Monotonic Code Block Cursor Tracking ($O(\log N) \to O(1)$)

- **Problem**: `isInCodeBlock(node.from, ctx.codeBlockRanges)` performed a binary search ($O(\log N)$) across all code block ranges for every non-code node encountered during the walk.
- **Solution**: Because `tree.iterate` traverses the syntax tree strictly in ascending document order, code block containment is resolved using a forward-advancing monotonic index cursor (`currentCodeBlockIdx`). This reduces code block containment resolution from $O(\log N)$ to amortized $O(1)$ per node.

### 3. Elimination of Post-Walk Scans (`handleHeading7Lines`)

- **Problem**: `handleHeading7Lines(0, doc.length, ctx, collector)` ran a full post-walk line iteration across the entire document to detect 7-level headings (`#######`), regardless of whether any `#` characters existed in the file.
- **Solution**: Track `#` token presence during the single tree walk. If no heading-7 markers exist in the document, the entire post-walk line iteration is bypassed.

### 4. Array Allocation & GC Pressure Reduction in `makeCollector`

- **Problem**: `makeCollector()` created fresh empty arrays `widgets: Range<Decoration>[]` and `replaces: Range<Decoration>[]` per rebuild, generating garbage collection pressure in V8/the browser engine during rapid 100+ WPM typing bursts.
- **Solution**: Optimize the internal collection buffer and avoid intermediate object wrappers for point/line decorations, keeping keystroke memory allocations near zero.

### 5. Synchronous Keymap Prevention of Native Event Backlog (Key Repeat / Hold-Backspace)

- **Problem**: In the `input` extension group, `@codemirror/commands`'s `defaultKeymap` and `@codemirror/autocomplete`'s `closeBracketsKeymap` were omitted. Pressing or holding `Backspace` left the `keydown` event unhandled (`event.preventDefault()` was never called). The pre-Electron webview on Linux fell back to native `contenteditable` deletion: executing C++ editing operations, mutating the DOM, and notifying CM's `DOMObserver` to re-sync state. Under OS key repeat (30–50 Hz), native deletions could not keep pace with keystroke arrival, causing dozens of unprocessed deletions to queue up in the browser's native event loop. When the user released the key, the `keyup` event waited behind the backlog, causing the editor to keep deleting text for hundreds of milliseconds after release.
- **Solution**: Register `keymap.of([...closeBracketsKeymap, ...defaultKeymap])` in the `input` extension group. `deleteCharBackward`, `deleteCharForward`, `deleteGroupBackward`, and `deleteBracketPair` execute synchronously in memory (<0.1ms) and call `event.preventDefault()`. The browser's native contenteditable pipeline is bypassed entirely, keeping the OS/browser event queue empty so deletion halts immediately on key release (matching Obsidian parity).
- **Problem (follow-on)**: Even with `preventDefault()`, the pre-Electron webview on Linux
  Wayland does not coalesce or discard auto-repeat `keydown` events when the
  repeat rate (40 Hz / 25 ms) outpaces frame rendering: intermediate
  deletions keep draining after the key is physically released, so deletion
  overshoots on `keyup`.
- **Solution (follow-on)**: The frame-gated `keyRepeatCoalescingExtension`
  (`packages/editor/src/input/key-repeat-coalescing.ts`) drops a repeating
  Backspace/Delete `keydown` until the previous deletion has painted to an
  animation frame, keeping the OS/webview event queue empty — deletion stops
  the instant the key is released (zero overshoot). The extension's
  `domEventHandlers` and `PreviewScheduler` memoize the per-event result so
  the second listener cannot re-derive state and trip the 65 ms same-key
  window.

---

## Comprehensive Edge-Case Handling

| Edge Case Scenario                               | Failure Mechanism                                                                    | Architectural Solution                                                                                                                 |
| :----------------------------------------------- | :----------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| **Large Note Boundary ($4\text{KB}$ Threshold)** *(superseded by ADR-085 — the threshold and lazy map are deleted; every edit rebuilds the window)* | Keystrokes near the threshold flip between full rebuild and lazy map | ~~`LAZY_DOC_THRESHOLD` + hysteresis~~ |
| **Rapid Selection Moves vs. Typing** *(superseded by ADR-085)* | Click or arrow keys moving into a widget require instant reveal | Window rebuild on selection; window expanded to contain every selection range. |
| **Fast Typing at Document Start (Pos 0)**        | Inserting `#` at pos 0 can desynchronize heading line styles                         | Empty selection during typing is treated as the active-line signal, preventing premature marker hiding.                                |
| **Nested Elements (Callouts inside Lists)**      | Inner nodes double-triggering line classes                                           | Handlers check parent containment; callout matching takes precedence over plain blockquote styling.                                    |
| **Widget Replacement Detachment**                | Async widgets (DQL, Mermaid) replacing mid-typing                                    | Widget `toDOM` verifies element attachment and query matching before committing paints.                                                |
| **Key Repeat / Hold-Backspace Backlog**          | Unprevented `keydown` falls through to native `contenteditable`, buffering in the browser | Register `defaultKeymap` + `closeBracketsKeymap` in `input`: in-memory CM dispatches call `preventDefault()`, eliminating queue bloat. |

---

## Verification Plan

1. **Isolation Benchmark**: Run `dev:editor-benchmark-isolation` verifying full-stack $p95 \le 2.0\text{ms}$ @ 100KB across all variants (`base`, `+syntax`, `+links`, `+live-preview`, `full`).
2. **Automated Unit Tests**: All 278 `packages/editor` vitest suites must pass clean.
3. **Memory Stability**: Profile V8 heap allocations during 1,000 simulated consecutive keystrokes to ensure zero memory leaks.
