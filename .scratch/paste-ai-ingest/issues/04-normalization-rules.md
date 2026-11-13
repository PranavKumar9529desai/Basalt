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

## Answer

Every rule is a module under `src/rules/`, wired in the documented order: HTML stage
`code_language` → `table`, Markdown stage `whitespace` → `list_repair` → `math` →
`heading_emphasis` → `frontmatter`; `citations` and `math` also rewrite the parsed
tree before serialization. `rules::apply` is idempotent (`rules/mod.rs` tests), and
the cross-rule fixtures live in `tests/rules.rs`.

**List repair (the deliverable this ticket named and did not have):** vendor markup
wraps every item in `<p>`, so htmd separated a parent item from its sub-list with a
blank line (tight list → loose), and GitHub/Claude task lists lost their state
because the checkbox is an `<input>` htmd drops. `rules/list_repair.rs` adds an HTML
`input[type=checkbox]` handler inside `<li>` (`[x]`/`[ ]`), tightens the blank line
only when the next content line is a deeper list item (a multi-paragraph item keeps
its blank line), and closes the task marker to one space so `basalt_parser::task_scan`
recognises `- [x]`. Fenced code is never touched; fixtures in `tests/rules.rs`
(`vendor_nested_list_stays_tight`, `multi_paragraph_list_item_keeps_its_blank_line`,
`task_list_checkboxes_keep_their_state`, `a_checkbox_outside_a_list_is_not_a_task`).

**Embed guard:** pasted `![[target]]` stays text — the converter escapes the brackets
(`!\[\[target\]\]`), proven by the probe recorded in this effort; a pasted leading
`---` is escaped by `frontmatter`, so it cannot synthesize frontmatter.
