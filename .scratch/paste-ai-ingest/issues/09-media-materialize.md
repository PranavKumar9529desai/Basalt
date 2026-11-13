# 09 — Media materialization into the attachment policy

**Type:** task
**Status:** resolved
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

## Answer

`materialize_paste_assets` (endpoint 1005) writes through `save_attachment_impl`, so
placement, naming, extension inference and content-hash dedupe stay in one pipeline.
`data:` is local-only (png/jpeg/gif/webp/avif, base64 pre-cap, decoded cap, magic must
match the declared type); `https` goes through `basalt-media`; `HostNotAllowed` is a
silent passthrough because the host was never eligible.

Blocking work runs on the tokio blocking pool, four in flight, under an 8s watchdog
cancellation re-checked before every write. The renderer fires materialization
detached after the Markdown upgrade and rewrites only the exact `![alt](url)` targets
that produced a file, in one dispatch; failures collapse to one status line.

Verified: 199 napi tests (9 new), 5 noteIO cases, check:ipc current, tsc clean.
Commit `815f4912`.

**Plain-lane images:** the HTML tree is not the only source. ChatGPT's
`text/plain` serialises inline images as Markdown *links*
(`[alt](https://images.openai.com/…)`); `rules/link_images` turns links on the
image-CDN allowlist into images, and the plain lane now plans assets from the
converted Markdown (`asset_plan::collect_from_markdown`), so those images are
downloaded and rewritten like HTML ones. Generated SVG stylesheets leaked by the
plain copy are dropped by `rules/css_noise` (43.8 KB sample → 17.1 KB of text,
six image assets).

**Non-materialized images (the chip the ticket required):** a remote
`![](https://…)` renders as an inline chip in live preview — host + one `Save`
action — because production `img-src` has no `https:`. The action calls the same
`materialize_paste_assets` endpoint through `ViewServices.materializeRemoteImage`
and rewrites the Markdown to `![[path|alt|size]]` (declared dimensions survive);
a non-allowlisted host reports `Host not allowed`, a failed download reports
`Save failed`, and the document is untouched in both cases. No render-time egress, no CSP
change. `packages/editor/src/preview/embeds.ts` (chip),
`packages/editor/tests/preview/remote-image-chip.test.ts` (4 cases).
