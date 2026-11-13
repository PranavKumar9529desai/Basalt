# 08 — Allowlisted media fetch with guardrails

**Type:** task
**Status:** resolved
**Blocked by:** 17

## Question

What is the fetch implementation that makes the ten gates executable and testable?

## Context

New `crates/basalt-media`, IO allowed, `reqwest` + rustls. Gates (normative):
https only; allowlist suffix match with dot boundary; DNS resolved by us and every
address rejected if loopback/private/link-local/ULA/unspecified/multicast (with
IPv4-mapped IPv6 canonicalised); connect to the pinned address; at most 2 redirects
re-validated per hop; no credentials, trimmed referer; decompressed byte counter
capped at 10MB; `Content-Type` must be `image/*` and agree with magic bytes (reuse
the ADR-084 sniffer); SVG stored but tagged script-untrusted; 5s connect / 15s wall,
4 concurrent, 30 per paste.

## Done when

- Every gate has a test against a local mock server, including a private-IP
  redirect hop and an HTML-masquerading-as-PNG response.
- No new file-writing path: the crate returns bytes, it never writes.
- Documented in the ADR as normative, numbered 1-10.

## Security constraints (from independent review)

- "Reuse the ADR-084 sniffer" is not implementable as written: there is no image
  sniffer (only `sniff_content` text-vs-binary and `infer.rs`, which has no SVG
  signature). Define an explicit table here: PNG/JPEG/GIF/WebP/AVIF/BMP magic bytes
  plus a strict textual `image/svg+xml` check, and require an exact
  (Content-Type, sniffed ext) match with no fallback.
- Add dimensions/size sanity beyond the 10 MB compressed cap (decompressed byte
  counter already required) and a per-paste global deadline with cancellation; the
  current 30 x 15s budget allows a multi-minute worst case.
- State the invariant: `svg` stays `AssetKind::Image` and is only ever rendered via
  `<img>`; it must never be served to an iframe surface.

## Answer

`crates/basalt-media` on `ureq` (already in the workspace) with rustls, gzip disabled
so decompression happens under our own byte counter. All ten gates implemented:
`PinnedResolver` refuses any `host:port` this crate did not validate, so a second
lookup cannot rebind; `max_redirects(0)` plus a manual loop re-running gates 1-4 per
hop; `MultiGzDecoder` + `read_capped` for the 10 MiB decompressed cap; IPv4-mapped
IPv6 canonicalised before the range checks; `allow_loopback` is `pub(crate)` and only
reachable from the `#[cfg(test)]` seam.

40 tests against a loopback fixture server; clippy `-D warnings` clean. Commit `5dc2d5b4`.
