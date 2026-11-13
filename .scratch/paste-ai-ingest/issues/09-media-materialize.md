# 09 — Media materialization into the attachment policy

**Type:** task
**Status:** claimed
**Blocked by:** 07, 08

## Question

How do fetched bytes become `![[...]]` under the existing placement rules, and
what does a partial failure look like?

## Context

Reuse `save_attachment` / `crates/basalt-vault/src/attachment` placement (flat,
by_note, by_type, by_date, same_folder, subfolder) and content hashing for dedupe.
`data:` URIs decode locally and never touch the network. Non-allowlisted hosts keep
their URL verbatim. Widget lane must stay self-contained (`fetch()` cannot reach a
custom scheme), so no vault-relative asset loading inside widgets.

## Done when

- Pasting a response with remote images writes hashed assets and rewrites embeds.
- Allowlisted host failure keeps the original URL plus one aggregated warning
  ("N images could not be saved, they may expire").
- `data:` URI path tested; dedupe proven by pasting the same payload twice.
- Downloads never block the text commit (async, 4 in flight).

## Security constraints (from independent review)

- `data:` materialization is gated too: only `data:image/(png|jpeg|gif|webp|avif)`
  under the same 10 MB cap, magic-checked. `data:text/html` and unbounded
  `data:image/svg+xml` must not become vault assets.
- Non-materialized remote images are never auto-loaded if ticket 01's `img-src`
  omits `https:`; the note shows a chip with an explicit load action.
