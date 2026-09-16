---
id: T2
type: grilling
status: open
assignee:
blocked_by: T5
created: 2026-09-16
map: ../plugin-system-map.md
---

# T2 — JS plugin authoring path

## Question

ADR-054 Phase 4 defers JS/TS authors. Decide the pipeline and timing:

- (a) **Javy** (Shopify/Bytecode Alliance, JS→WASM component): authors write JS, build produces a WASM component implementing the same WIT world; host unchanged. Small modules (1–16KB static). Proven by Shopify Functions.
- (b) **QuickJS embedded in a Rust guest wrapper**: more control, heavier guest, two toolchains.
- (c) **Defer entirely**: Rust-only plugins until a real demand signal; the JS path is speculative weight now.

Timing sub-question: ship alongside Phase 0 (grows the author pool immediately) or after the Rust path is proven?

**Resolve:** pipeline choice, timing, and what the guest toolchain looks like.

## Resolution

*(filled when worked — grilling session with the user)*

## Context pointer

*(one-line gist appended to map Decisions so far upon close)*