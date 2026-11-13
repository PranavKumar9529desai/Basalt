# 04 — Normalization rules

**Type:** task
**Status:** resolved
**Blocked by:** 03

## Question

Which deterministic transforms turn vendor output into Basalt Markdown, and in
what order do they run?

## Context

Rules: `\(x\)`/`\[x\]` to `$x$`/`$$x$$`; drop redundant `strong` inside headings
(`<h2><strong>H</strong></h2>` must not become `## **H**`); strip `style` attributes
and `--tw-*` noise (measured: clipboard HTML carries computed styles); map
`class="language-x"`/`data-language` to fences; scrub `&nbsp;`/zero-width;
table policy (simple to GFM, complex to sanitized HTML block); nested list repair.

## Done when

- Each rule is a separate module with its own fixtures and a documented order.
- Idempotent: running `normalize` twice yields the same markdown.
- A rule never rewrites content outside its concern (no prose edits).

## Security constraints (from independent review)

- The converter emits **raw** HTML blocks. It never sanitizes and never owns an
  allow-list: DOMPurify at the render sink (`preview/html-sanitize.ts`) is the sole
  sanitizer (ADR-019). Any allow-list in this crate is a routing heuristic only.
- Reuse, don't re-implement, Unicode scrubbing that `input/paste-cleaner.ts` already
  performs on the plain-text lane (ANSI, NBSP, zero-width, glyphs). This ticket owns
  only HTML-derived text.
- Never emit a leading `---` fence, so a paste at offset 0 cannot synthesize
  frontmatter; pasted `![[...]]` stays text.
- A fixture must prove `<img src=x onerror=...>` inside a pasted table survives
  conversion as inert text and is neutralised at the render sink.
