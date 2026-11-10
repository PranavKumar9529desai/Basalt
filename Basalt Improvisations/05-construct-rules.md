# Construct rules: Obsidian vs Basalt

**Status:** loop demo — one construct resolved end to end; 23 pending.
**Pinned:** Obsidian 1.14.4 (`entry.js`) against Basalt at this commit.
**Guard:** `node scripts/compare/constructs.mjs --check`.

## 1. What this document is

The editor comparison resolves one markdown construct at a time. Each row
records three facts per side — **reveal trigger**, **what gets emitted**, and
**what style applies** — then a verdict. Rows are the checklist; the guard fails
when Obsidian ships a construct that has no mapping here, so the checklist
cannot silently fall behind.

Verdict vocabulary: `same` · `differs` · `missing` · `reject` (Obsidian carries
a workaround we must not copy) · `fixed` (difference closed in this batch).

## 2. Checklist

Their 24 live-preview constructs are extracted from the brace-matched
`buildDeco` body in `entry.js`. Our side names the module that owns the same
construct; `—` means deliberately no decoration-layer counterpart (the rule
lives in a widget or a syntax theme instead).

Run `node scripts/compare/constructs.mjs` for the live table; it prints
`analysed N/24` and every pending construct.

## 3. Resolved rows

| Construct           | Obsidian                                                                                                                                                                                                            | Basalt                                                                                                                                                                       | Verdict |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `formatting-header` | `entry.js:184701-184706`: reveal when the selection overlaps **the line** (`o(line.from, line.to)`) **or** `line.text.trim() === token.trim()`. Revealed means **no decoration at all** — the marker stays raw text | `mark-hiding.ts`: reveal (as `cm-live-block-mark`, a delimiter colour) only when the node sits on the **active line**; otherwise `cm-live-hide` over marker + trailing space | fixed   |

**What the difference was.** A heading whose line contains only the marker
(`## ` and nothing else) was concealed when the cursor was elsewhere. Visually
that leaves a blank line where an empty heading exists — unclickable, and
indistinguishable from an empty paragraph. Obsidian never conceals it.

**What changed.** `packages/editor/src/preview/mark-hiding.ts` gained
`isMarkerOnlyLine(node, state)` — true when `line.text.trim()` equals the
marker text — and `handleMarkHidingNode` now returns without emitting any
decoration for a marker-only `HeaderMark`, on or off the active line. This
matches Obsidian's emitted state exactly: raw text, no class, no colour.

**Verification.** `packages/editor/tests/preview/mark-hiding.test.ts` — five
added cases (non-active line, active line, trailing spaces, marker plus content
still concealed, `QuoteMark` unaffected). Whole file: 18 tests passing.

## 4. Open decision from that row

Obsidian's revealed state for a header is _no decoration_ — plain text at body
colour. Ours is `cm-live-block-mark`, a muted delimiter colour. Same for
`QuoteMark`.

Not changed, because it is a deliberate styling choice we may want to keep, not
a bug: hiding the difference would have meant silently restyling every heading
delimiter in the app. It is recorded here so the next row can decide it once,
for all block marks, with a screenshot pair.

## 5. Go, kept while `formatting-header` is the only resolved row

The loop works when, for any construct, we can state: their trigger, their
emitted class, their styles, ours, and a verdict — with anchors on both sides
and a test or measurement that proves the change. `formatting-header` above is
that form filled in; the remaining 23 get the same treatment.
