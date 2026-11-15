# ADR-105: Paste Ingest and Normalization — Host Read, Rust Convert, Four Lanes

**Decision (TL;DR):** Paste from an AI tool enters through Electron main, which
reads every clipboard flavour including the raw source-URL format; a pure Rust
crate (`basalt-paste`) converts and classifies it into one of four lanes —
markdown, static inline HTML, SVG asset, HTML widget asset — and returns
Markdown plus an asset plan and warnings; the editor commits the plain text
immediately, upgrades asynchronously, and the whole paste is one undo step. The
renderer-side Turndown path is deleted at cutover, not kept as a fallback.

**Status:** Accepted (2026-11-13); implementation in flight (`basalt-paste`,
host payload command, lane classifier, widget assets)
**Date:** 2026-11-13
**Extends:** ADR-041 (clipboard service), ADR-047 (paste cleaning), ADR-005
(TypeScript/Rust split)
**Relates:** ADR-019 (HTML sanitization at the render sink), ADR-084 (asset
format table), ADR-104 (one markdown renderer), ADR-106 (HTML widget embedding),
ADR-091 (Electron runtime)

---

## Context

Pasting from Claude, ChatGPT, Gemini, or DeepSeek yields `text/html` built for a
browser: computed styles inlined, utility-class soup (`--tw-*` variables
included), vendor wrapper elements, LaTeX in `\(...\)` form, `&nbsp;` padding,
and — in the same payload — tables, code blocks, charts, and sometimes a full
`<html>` document. The plain flavour is the same answer flattened.

The current path cannot carry that payload. `Cmd/Ctrl+V` is bound at app level
(`packages/keybindings/src/keybindings.json:38`) and routed through
`editor:paste` → `routePaste()`
(`apps/desktop/src/renderer/shared/commands/editorCommands.tsx`), which builds a
synthetic `DataTransfer` with `text/plain` and image bytes and **no
`text/html`** (verified in the repo). Conversion to Markdown happens in the
renderer with Turndown (`features/editor/lib/htmlToMarkdown.ts`, `turndown`
declared in `apps/desktop/package.json`), so a rich paste is either lost on the
keyboard path or produced by a second, unversioned converter inside the UI
process.

Two constraints bound any replacement. `packages/editor` is IPC-free and its
widget DOM is React-free, so the editor cannot own a clipboard or host call; the
CM6 paste handler is synchronous — it reads the event, calls
`preventDefault()`, then upgrades asynchronously — and must stay that way.
And a paste is attacker-adjacent input: the pasted HTML is untrusted.

## Decision

### 1. Ingest in the host, not the renderer

Electron main reads the clipboard with `clipboard.read()`, which exposes
`text/plain`, `text/html`, and the raw OS formats (measured; the probe table is
in [ADR-106](106-html-widget-embedding.md#measured-probe-table)). On Linux
Chromium writes the source URL as `chromium/x-source-url`, raw UTF-8. One host
command returns `{ html, plain, sourceUrl, formats }` to the renderer. Hard caps
apply before any parse — 8 MB of HTML flavour and a total buffer bound — because
the Rust core is in-process N-API and an unbounded parse freezes the main
process. Beyond a cap the paste falls back to plain text plus one non-blocking
warning.

The renderer never calls `navigator.clipboard.read*` for paste: Chromium gates
async reads behind a permission bubble rendered inside the app window, which is
a website affordance in a native editor (ADR-041).

### 2. Conversion is a pure Rust crate

`crates/basalt-paste` owns normalization: no IO, no clock, no globals. The
surface is `normalize(input, ctx) -> Pasting`, where input carries the HTML,
plain text, source URL and paste options, and the result carries Markdown, the
lane decision, the asset plan, and warnings. It mirrors the
`crates/basalt-vault/src/attachment` style: callers pass a context, get a value
back.

The base converter is `htmd` (the Rust port of Turndown). It must reproduce the
current JavaScript output on a golden fixture set **before** any new rule is
added; behaviour changes are then deliberate rules with their own fixtures, not
converter drift.

The crate emits raw HTML blocks where a construct has no Markdown form. It never
sanitizes and never owns an allow-list: DOMPurify at the render sink
(`packages/editor/src/preview/html-sanitize.ts`) remains the sole sanitizer
(ADR-019). Any tag list inside `basalt-paste` is a routing heuristic.

This moves HTML→Markdown and nothing else. ADR-047's terminal-artifact scrub
stays TypeScript in `packages/editor/src/input/paste-cleaner.ts` on the
plain-text lane; its "TypeScript, not Rust" reasoning is untouched.

### 3. Four lanes, one precedence

| Lane                  | Payload                                                                                                 | Landing                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 1. Markdown           | no HTML, or HTML that converts to ordinary Markdown (unknown vendor wrappers included)                  | text in the note                                         |
| 2. Static inline HTML | allow-listed static markup Markdown cannot express (`<details>`, `<figure>`, `<video>`, `<sup>`, `<svg>`) | raw HTML block in the note, sanitized at the render sink |
| 3. SVG asset          | a single `<svg>` root with no `<script>`                                                                | `.svg` vault asset, embedded as media                    |
| 4. HTML widget asset  | a payload that executes itself: `<script>` or a layout `<style>`                                       | `.html` vault asset, rendered only through ADR-106       |

Precedence is widget → SVG → inline → markdown, evaluated once, O(n), with no
second parse.

**A widget is a document that executes itself, and nothing else.** Neither size
nor an authored `<html>`/`<head>`/`<body>` wrapper selects lane 4 (html5ever
injects those three around every fragment, so they carry no signal). A card
with no script or stylesheet is inert inside the sandbox: `form-action`,
`frame-src` and `media-src` are `'none'` (ADR-106), and the vendor CSS that made
it look like a card never crossed the clipboard (shadow DOM is not serialized).
A bare `<canvas>` is excluded for the same reason in a sharper form — it is a
bitmap target, not a program, so a copied canvas with no drawing script is an
empty box; when the script arrives, the script is what selects the lane.
Writing such cards as widgets produced exactly the broken pastes that motivated
this rule — an empty 3 KB `<response-element>` and a 374 KB carousel, both
rendering nothing. Unknown elements are therefore transparent: the converter
drops the tag and keeps the text, so a vendor wrapper is lane 1. This supersedes
the earlier "static markup that is large or wrapped in a document" rule, which
was the source of those cards.

Vendor identity never selects a lane. It shapes Markdown rules only. The lane-2
allow-list is a routing heuristic and must say so in its module doc, because it
is not a security boundary — the sandbox (ADR-106) and DOMPurify are.

### 4. Normalization rules run in a fixed order

Each rule is its own module with its own fixtures. The order is normative:

1. **Code-language capture** — read `class="language-x"` / `data-language`
   before any class is dropped.
2. **Presentation scrub** — remove `style` (including `--tw-*` noise), classes,
   and vendor-only wrapper attributes; keep structure. Carved islands get the
   same treatment for `style` attributes: a vendor copies the element's computed
   state as an inline declaration block (measured up to 374 KB per card), and it
   references a stylesheet that never crossed the clipboard. The stylesheet that
   *does* arrive is collected separately, as document `<style>` blocks.
3. **Whitespace** — `&nbsp;` to space, zero-width removal, collapse blank runs.
   The plain-text lane reuses `packages/editor/src/input/paste-cleaner.ts` for
   ANSI/Unicode scrubbing; the crate does not re-implement it and owns only
   HTML-derived text.
4. **Headings** — drop a sole `strong`/`b` child of a heading, so
   `<h2><strong>H</strong></h2>` is `## H`, never `## **H**`.
5. **Lists** — repair vendor-nested or `ul`-less list markup without reordering
   items.
6. **Math** — `\(x\)` / `\[x\]` to `$x$` / `$$x$$`, in text nodes only, never
   inside code or fences.
7. **Tables** — a simple table becomes a GFM pipe table; a table with
   `colspan`/`rowspan` or block content stays a raw HTML block and is sanitized
   at the render sink.
8. **Vendor shapes** — measured, not assumed. Four shapes pin the pipeline in
   `tests/vendor_shapes.rs`: citation markers unwrap to their literal text
   (`<sup>[1]</sup>` → `[1]`, never `$$1$$` and never a footnote without a
   definition), Gemini/DeepSeek LaTeX converts, ChatGPT `strong`-in-heading
   collapses, and Claude's artifact wrapper is a plain wrapper (Markdown). No
   per-vendor rule table exists: none was justified by a captured defect, and a
   data file nobody loads is dead weight.
9. **Mermaid fences** — a fence with no language whose first content line is a
   Mermaid opener (`flowchart LR`, `sequenceDiagram`, …) is labelled `mermaid`.
   A vendor copies the *rendered* block, so the `language-*` class is gone and
   the content is the only evidence left; `graph = nx.Graph()` and similar code
   stay untagged.
10. **Final guard** — never emit a leading `---` (a paste at offset 0 could
   synthesize frontmatter), and a pasted `![[...]]` stays text.

The **rule pipeline** is idempotent (`rules::apply(apply(x)) == apply(x)`, tested
in `rules/mod.rs`), and every rule stays inside its concern. `normalize` itself is
not idempotent across formats, and should not pretend to be: feeding its Markdown
back in would serialize that Markdown *as HTML*, escaping `#` and re-parsing raw
HTML tables. The earlier version of this ADR claimed otherwise; the test that
"proved" it was passing without exercising the converter.

### 5. Provenance is read, not guessed

`SourceId` resolution uses the host-read source URL first: `chromium/x-source-url`
on Linux, `org.chromium.source-url` on macOS (Windows name unverified; generic
path until captured). The match is on the exact registrable host (`claude.ai`,
never `claude.ai.evil`); malformed or non-UTF-8 values are `Unknown`, and
`Unknown` degrades to the generic path without error or warning noise. DOM
class-name fingerprints are a fallback signal only and are never load-bearing.

Provenance is advisory by construction. The source URL is clipboard metadata
that any application can write, so it may never widen the media allow-list,
select a different sandbox, or fabricate a lane. It is displayed as text, never
as HTML.

### 6. The paste contract: plain text first, async upgrade, one undo

1. The CM6 handler inserts the cleaned plain text immediately and calls
   `preventDefault()` — no await inside the DOM handler, and `clipboardData` is
   never read after the tick.
2. The host round-trip and `normalize()` run asynchronously; the rich result
   replaces the provisional insert.
3. The provisional insert and the upgrade are a **single undo step**. Undo after
   a rich paste removes the paste, not half of it.
4. If the host call or normalization fails, the plain insert stands and one
   non-blocking warning is shown. A paste never leaves the note empty.

The commit budget is p95 under 50 ms for a payload within the caps; the cap is
stated with the budget so it cannot be read as a promise for any size. Media
downloads never block the text commit (ADR-084 placement rules, asynchronous,
bounded concurrency).

### 7. The JavaScript Turndown path is deleted

At cutover, `apps/desktop/src/renderer/features/editor/lib/htmlToMarkdown.ts`,
its test, and the `turndown` dependency in `apps/desktop/package.json` are
deleted. There is no shadow converter: two converters on one paste path is
exactly the drift ADR-104 removed for markdown rendering.

## Consequences

- Rich paste works on the keyboard path, because the host payload carries
  `text/html` instead of the command rebuilding a `DataTransfer` without it.
- `packages/editor` stays IPC-free: the host call is an injected callback, and
  the editor keeps its synchronous-handler shape.
- Normalization is testable without a browser: a pure crate, golden fixtures,
  no clipboard and no clock.
- A paste that exceeds the caps degrades to plain text with one warning instead
  of risking the main process.
- Cost: one host round-trip per paste (bounded by the 50 ms budget) and a new
  Rust crate to maintain.
- The lane classifier is a routing heuristic; a payload that lands in the wrong
  lane is a UX bug, never a security claim.

## Alternatives rejected

| Alternative                                             | Why not                                                                             |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Keep Turndown in the renderer and add a source-URL read | Two runtimes on one path, and the renderer still cannot read raw OS formats         |
| Port the converter but keep Turndown as fallback        | The anti-shadow rule: a silent second converter hides rule drift forever            |
| Sanitize in Rust while converting                       | Parser differential / mXSS — sanitization belongs in the browser's parser (ADR-019) |
| Decide lanes by vendor                                  | A vendor can rename or wrap its markup; lanes must come from the payload's shape    |
| Trust the source URL to relax policy                    | Clipboard metadata is writable by any app; provenance is advisory                   |

## Validation

- `cargo test -p basalt-paste` reproduces the frozen Turndown fixtures, then the
  rule fixtures; the rule pipeline is idempotent on every fixture.
- Lane fixtures: an empty vendor card and a custom-element wrapper stay
  Markdown, a bare `<canvas>` stays Markdown, a 20 KB `<details>` stays inline
  HTML, `<svg>` with a `<script>` child is a widget, and a fragment containing
  one `<script>` is a widget.
- A fence with no language whose body opens `flowchart`/`sequenceDiagram` is
  labelled `mermaid`; a labelled fence and ordinary code are untouched.
- A carved island carries no `style` attributes; its document CSS still travels.
- A pasted `<img src=x onerror=...>` inside a table converts to inert text and
  is neutralized at the render sink.
- Paste at offset 0 does not synthesize frontmatter; `![[x]]` stays text.
- `turndown`, `htmlToMarkdown.ts`, and its test are gone from the tree at
  cutover.
