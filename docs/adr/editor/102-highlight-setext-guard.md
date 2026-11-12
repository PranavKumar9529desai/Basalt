# ADR-102: `==` Highlight vs Setext Heading — Guard the Underline, Commit the Closing Run

**Decision (TL;DR):** A line consisting of exactly `==` is never a CommonMark setext underline; the paragraph above it stays a paragraph. `=` and `===`+ keep their setext meaning, and the `---` H2 / horizontal-rule precedence is untouched. Enter with the caret immediately before an auto-inserted closing run ends the line after that run, so the pair is never stranded on the next line.

## Status

Accepted (2026-11-12). New. Extends ADR-101 (highlight colors) and ADR-026 (syntax registry).

## Context

A colorized highlight with the caret before its closing pair — `==🟡new|==`, the state left by the highlight palette (`composer/flows.ts`, `keep-caret`) — split the pair on Enter:

```
==🟡new==
==
```

A line of exactly `==` directly under a paragraph is a valid setext H1 underline (CommonMark §4.3), so Lezer emitted `SetextHeading1` for the line above. `preview/headings.ts` mapped it to `cm-live-heading-1`, `editor.css` sized that at `1.618em` with heading padding, and the underline `==` is a `HeaderMark`, hidden by mark-hiding on non-active lines. The result was a size jump with no `#` and no visible cause. Deleting the `==` line reverted it.

Obsidian's Live Preview has the same setext behavior (public forum reports), so the defect is the `==`-vs-`=` ambiguity, not a parser bug. Three fixes were considered and rejected:

- **Remove `==` auto-pairing.** Four `=` presses instead of two, and it contradicts ADR-101 §2 ("pairs on the second stroke").
- **Move the caret past the closing pair at color-pick time.** Breaks mid-sentence typing (the next character lands outside the highlight) and does nothing for the path where no color is picked.
- **Replace the named `SetextHeading` parser slot.** `isHorizontalRule` decides HR-vs-setext by looking up the built-in leaf factory by identity; replacing the slot makes `text\n---` an HR instead of an H2 (verified in a prototype).

## Decision

### 1. A line of exactly `==` is paragraph text

`setextHeadingGuard` (`syntax/setext-guard.ts`) is a leaf parser installed before `SetextHeading`. On a line whose remaining underline run is exactly two `=` (trailing spaces allowed), it removes the setext parser from that leaf's active parser list and returns `false`, so the line is ordinary paragraph content and the paragraph continues through it. Every other underline form delegates to the built-in parser unchanged.

The guard is registered through the highlight manifest (`syntax/registry.ts`), so the one grammar drives editing, reading mode, export, and the outline. It replaces no named parser: the built-in factory stays installed for the HR precedence check.

### 2. Enter commits a stranded closing run

`closingDelimiterEnterKeymap` (`input/closing-delimiter-enter.ts`) fires only when the caret is collapsed and everything between it and the end of the line (trailing spaces aside) is one closing run: `==`, `**`, `__`, `~~`, `$$`, `%%`, `]]`, `*`, `_`, backtick, `]`, `)`, `}`, `"`, `'`.

It moves the line break to after the run. To keep list and blockquote continuation, it runs `insertNewlineContinueMarkup` against a state whose caret sits at the line end and applies the resulting change to the live state as one transaction (one undo step). Outside a markdown block (code, HTML) the command declines and a plain newline is inserted after the run. Text after the cursor, a non-empty selection, multiple cursors, and IME composition all fall through to the default Enter.

### 3. `markdownKeymap` runs in the documented keymap order

`markdown()` installs its own `Prec.high` `markdownKeymap` unless told not to, which outranked the ordered keymap list in `createEditorExtensionGroups` — Enter in a list or blockquote was handled there before the closing-run binding could see it. `createEditorExtensionGroups` now passes `addKeymap: false` and keeps `...markdownKeymap` in its explicit position (after pair deletion, history, and the closing-run Enter). The precedence comment in `editor-groups.ts` matches what actually runs.

## Consequences

- `==word==` + Enter produces `==word==` then a new line; `text\n==` stays one paragraph; the outline no longer lists a phantom heading; reading mode and export agree because they share the grammar.
- Deliberate deviation from CommonMark for exactly two `=` only. `--` / `---` under text keep their setext/HR behavior; extending the guard to dashes would be a separate product decision about dividers.
- Coverage: `tests/syntax/setext-guard.test.ts` (parser trees) and `tests/input/closing-delimiter-enter.test.ts` (a real Enter dispatched into a real `EditorView`), plus the registry fixture `==not a heading==\n==`.
- Multi-line `==` highlights are not part of this change.
