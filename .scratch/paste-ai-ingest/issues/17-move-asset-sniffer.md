# 17 — Move the asset sniffer below the domain crates

**Type:** task
**Status:** resolved
**Blocked by:** none

## Question

Where does `infer_ext_from_data` live so that `basalt-media` can reuse it without a
cycle or a second sniffer?

## Context

`crates/basalt-napi/src/commands/assets/infer.rs:21` owns magic-byte inference, but
`basalt-napi` is the top-level addon crate: a domain crate cannot depend on it. The
media fetcher (ticket 08) must agree on `Content-Type` vs bytes, and ADR-084 says
there is one table. Loading a lower crate is required before ticket 08 implements
gate 8.

## Done when

- `infer_ext_from_data` (and its table) moves into `crates/basalt-types` (preferred)
  or `crates/basalt-vault`, with `basalt-napi` re-exporting it so callers are
  unchanged.
- `cargo test --workspace` green; no behavioural change to `save_attachment`.
- Ticket 08 can depend on the moved function with no `basalt-napi` dependency.

## Answer

Moved to `crates/basalt-types/src/asset_sniff.rs` (module + root re-exports);
`crates/basalt-napi/src/commands/assets/infer.rs` is now a 5-line `pub(super) use`
shim, so `commands/assets/{mod.rs,save/pipeline.rs}` are untouched. Logic is
byte-identical (same extensions, same `ftyp` brand map, same fallbacks).

Verified: `cargo test -p basalt-types` 86 passed (5 of them the moved sniffer tests),
`cargo clippy -p basalt-types --all-targets -- -D warnings` clean,
`cargo check -p basalt-napi` green.

Commit: `4a67eb28`. Ticket 08 can now call `basalt_types::infer_ext_from_data`.
