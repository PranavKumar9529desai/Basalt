# 03 — `basalt-paste` crate at parity with the JS converter

**Type:** task
**Status:** claimed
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
