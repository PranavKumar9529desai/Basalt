# Note prose content scope and chrome-only widget themes

- Status: accepted (amends the sanitization paragraph of [ADR-0104](./0104-markdown-rendering.md); the kernel measured-frame follow-up below supersedes the neutral-root discipline it originally stated)

Rendered note prose had two owners. The live-preview engine styled Markdown lines in `packages/ui/src/styles/editor.css` (`.cm-line.cm-live-heading-1..7`, `.cm-content pre` and kin), while materialised HTML blocks were styled by `HTML_TYPOGRAPHY_CSS`, a sheet the editor injected into `document.head` at mount (`preview/html-typography.ts`). The two recipes drifted. In reading mode the code card's `.generated .cm-code-card { margin: 0 }` (0,2,0) lost to `.cm-editor .cm-content pre { margin: 0.9em 0 }` (0,2,1), so the element CodeMirror measures carried `0.9em × 14px = 12.6px` of vertical margin and the dev probe fired:

```
[basalt] block widget "code-card" has vertical margins (margin-top: 12.6px, margin-bottom: 12.6px)
```

The margin was the symptom; the second owner was the cause. Every widget that renders authored prose had to win a specificity argument against a sheet it did not own, and the available answers — a `:not()` exclusion, one more wrapper `div`, a stronger selector, `!important` — keep the split and move the next collision. The same split produced the table's duplicate grid: `TABLE_BLOCK_THEME` and the HTML sheet each declared padding, borders, header weight and zebra rows.

## Decision

One content recipe, one opt-in scope, and widget themes that own chrome only.

**Content recipe.** `packages/ui/src/styles/editor.css` holds the single recipe for note prose: headings, paragraphs, marks, links, lists, blockquote, inline code, `pre`, the table grid, media, rules, `details`, `abbr`. It is the only place a native element's typography is declared, and it is delimited by `/* ==== prose-scope:start/end ==== */` so tooling and tests can read exactly that section. The recipe reads the same `--sat-*` tokens as the rest of the editor; the code and table values are the ones the reading card and the table widget already used, so migrating a surface does not change its look.

**Content scope.** A root opts in by carrying `.sat-prose`. The class marks "this subtree is authored note prose rendered as native DOM"; it is not a skin and not a marker for a particular widget. Current members: the sanitized HTML block (`html-block.ts`), the Markdown table (`table-widget.ts`) and the reading code card (`code-card-widget.ts`).

**Widget chrome.** Everything the recipe does not own is chrome: the scroll container, interactive gutters, add-row/add-column strips, copy and source controls, tooltips, focus rings, pointer affordances, the content root's box and positioning. Chrome lives in the widget's own `EditorView.baseTheme` and addresses its own classes, never a bare `pre`, `td` or `h1`.

**Opt-in rule.** A root joins the content scope when it renders authored note prose as native DOM — the same constructs a reader sees in the note body. It owns its own theme when it renders (a) query results or computed rows, (b) controls, (c) a diagram or a foreign document (Mermaid, KaTeX, an HTML widget iframe, a drawing, a canvas), or (d) an error/fallback surface with no authored prose. Applying the rule to the roster: `html-block`, `table-block` and reading `code-card` opt in; DQL, tasks, mermaid, math, media, drawing, frontmatter, plugin blocks, callouts and the error fallback stay out.

**Precedence.** Every selector in the recipe is wrapped in `:where(...)`, so each rule has zero specificity. A widget's chrome rule is an ordinary class (or class-descendant) selector and wins by cascade order without competing. A property that loses from inside a widget does not get rescued with `!important` or extra specificity; it moves to the recipe, or to that widget's chrome, whichever owns it.

**Kernel measured frame.** The kernel wraps every widget's content in one `.cm-block-frame` (`block-widgets/frame-theme.ts`: `display: flow-root`, `margin: 0`, no padding) and returns the frame, so the frame is the element CodeMirror measures on every path — successful mount, error fallback, and remount after a failed update. Specs return content; a content root's vertical rhythm, margin or padding, sits inside the frame and is included in the measured height, so no spec carries neutral-root discipline. The `root-geometry invariant` still applies, to the frame: it carries no vertical margin. A container shell (a callout claiming the widget) adds its classes to the frame itself, so the shell's paint and inset and the measured geometry are one element. The code card follows this shape: `div.cm-code-card.sat-prose` is content inside its frame and the copy control's positioning context; the inner `pre` is painted by the recipe; the theme carries position, sizing, and the zero margin on the inner `pre` that keeps the recipe's rhythm from opening a gap inside the card.

**Enforcement.** `tests/guard/prose-scope.test.ts` reads the marked section and fails a rule that is not zero-specificity and `.sat-prose`-rooted, a native-element typography rule outside it, and an ambient content selector in `packages/editor/src`. The same file pins heading declaration parity between the recipe's `h1..h6` and the `.cm-line.cm-live-heading-1..7` rules so the two surfaces cannot drift while both exist. The frame invariant is documented in `packages/editor/README.md` ("Block widget geometry") and `block-widgets/contract.ts`, and reported at runtime by the dev-only probe `warnOnBlockFrameVerticalMargin` (`block-widgets/root-geometry.ts`). There is deliberately no static lint rule for it: a class-name margin ban reintroduces per-widget exemptions, while the probe reports a margin on the element actually measured, whatever its source. `tests/block-widgets/prose-mount.test.ts` pins which roots opt in, and the widget tests assert the chrome themes carry no content properties.

## Consequences

- A raw `<h1>`, `<pre>` or `<table>` and its Markdown counterpart compute the same declarations from one section; a new surface joins by adding one class, and a new prose element is added once.
- The injected sheet, its `document.head` node and its three call sites are gone; theme changes no longer need to find a hidden stylesheet, and `bun run lint` can see the whole recipe.
- A widget that needs a different look for content owns that decision in its theme and states it as chrome, instead of inheriting an accidental winner.
- Removing the HTML sheet means raw-HTML tables adopt the canonical grid (content-sized width, 6ch minimum, tabular digits, zebra on even body rows) instead of the old ad-hoc cell styling. That is the intended parity change.
- The recipe is deliberately global CSS rather than a CM6 theme: reading mode, the HTML block and exported/static surfaces share it without an `EditorView`. CM6's generated theme classes would tie it to one view and reintroduce a second recipe for the surfaces that have no view.

## Follow-up — kernel measured frame (landed)

The kernel-wide measured frame deferred when this ADR was first written has landed as the **Kernel measured frame** decision above: one frame per widget, shell classes on the frame itself, content rhythm measured with the content, and the error/remount paths framed the same way. Direct `WidgetType` widgets that bypass the kernel (horizontal rule, callout header, unplaced placeholder, HTML card) stay outside this contract and keep their own root discipline. The per-spec neutral-root plumbing and the static vertical-margin lint allowlist that once guarded it are deleted; the README, the widget contract and the dev probe carry the invariant.

## Considered options

- **Exclude the card in the winner (`pre:not(.cm-code-card)`).** Fixes one selector and leaves both recipes; the next widget adds the next exclusion.
- **Bump the card's specificity (`pre.cm-code-card` and stronger).** Same split, now with an arms race, and the winner changes whenever a sheet loads later.
- **`!important` on the card.** Wins the declaration and loses the model: the content recipe can no longer adjust any `pre` anywhere.
- **Wrap every widget root in one more `div`.** A wrapper alone does not remove the ambient sheet; the card's `pre` keeps matching it one level deeper.
- **Keep `HTML_TYPOGRAPHY_CSS` and import it into the theme.** It is still a second owner and still invisible to the CM theme pipeline; deleting it is the point.