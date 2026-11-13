# 03 — `basalt-paste` crate at parity with the JS converter

**Type:** task
**Status:** resolved
**Blocked by:** none

## Question

What is the crate's public surface, and does `htmd` reproduce the current
`htmlToMarkdown.ts` output exactly before any new rule is added?

## Context

New crate `crates/basalt-paste`, pure (no IO, no clock), mirroring the
`basalt-vault/src/attachment` style: callers pass a context, get a value back.
Current JS path is Turndown with four options and zero custom rules — small
surface to port. `htmd` is the Rust port of Turndown and passes Turndown's suite.

## Done when

- `normalize(input, ctx) -> Pasting` defined: input carries html, plain text,
  source url, and options; output carries markdown, lane decision placeholder,
  asset plan, warnings.
- Golden tests reproduce today's JS output for a set of HTML fixtures.
- `cargo test -p basalt-paste` green; no dependency beyond `htmd`/`url` unless justified.

## Answer

`crates/basalt-paste` created (pure: no IO/clock/env/async), workspace member added.
Public surface: `PasteInput { html, plain, source_url, options }` →
`normalize()` → `Pasting { markdown, lane, assets, warnings }`, with
`rules::apply`, `classify::lane`, `provenance::detect`, `vendor` as stubs that
tickets 04-06 fill. Dependencies: `htmd 0.5` + `markup5ever_rcdom 0.38` (the tree
htmd already parses into, so asset planning reuses one parse).

**Accepted delta:** 7 of 8 fixtures are byte-identical to the current Turndown
output; tables are the exception. Turndown without `turndown-plugin-gfm` flattens a
table to loose paragraphs; htmd emits a padded GFM table. The test pins the GFM
output because a real table is the wanted behaviour (ticket 04 owns the table
policy for complex tables).

Verified: `cargo test -p basalt-paste` 8 passed, `cargo clippy --all-targets -D
warnings` clean. Commit `d5d03ff1`.
