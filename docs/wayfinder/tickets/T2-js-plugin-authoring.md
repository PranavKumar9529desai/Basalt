---
id: T2
type: grilling
status: closed
assignee:
blocked_by:
created: 2026-09-16
map: ../plugin-system-map.md
---

# T2 — JS plugin authoring path

## Question

ADR-046 Phase 4 defers JS/TS authors. Decide the pipeline and timing:

- (a) **Javy** (Shopify/Bytecode Alliance, JS→WASM component): authors write JS, build produces a WASM component implementing the same WIT world; host unchanged. Small modules (1–16KB static). Proven by Shopify Functions.
- (b) **QuickJS embedded in a Rust guest wrapper**: more control, heavier guest, two toolchains.
- (c) **Defer entirely**: Rust-only plugins until a real demand signal; the JS path is speculative weight now.

Timing sub-question: ship alongside Phase 0 (grows the author pool immediately) or after the Rust path is proven?

**Resolve:** pipeline choice, timing, and what the guest toolchain looks like.

**Resolved 2026-09-16 (user decision, no grilling needed).**

- **No JS authoring path.** WASM-only plugins: authors target `wasm32-wasip2` and implement the `basalt:plugin` WIT world (v0.1.0+). Recommended language: Rust. Any language targeting `wasm32-wasip2` (Zig, AssemblyScript, C via componentize-py orwit-bindgen bindings) is supported — no per-language adapters maintained by the host.
- **Rationale:** core plugins already cover the long tail of mainstream needs (built by Basalt maintainers in Rust). AI-assisted Rust authoring lowers the barrier to community contributions. Uniformity — one host, one WIT contract, one lifecycle model — eliminates an entire class of adapter bugs and "works in Rust, broken in JS" divergence.
- **Javy / QuickJS path explicitly rejected.** Javy produces core modules (not components), exported functions cannot accept arguments or return values, and its one-shot stdin/stdout invocation model is incompatible with Basalt's stateful plugin lifecycle (`init` → event subscriptions → `deinit`). Embedding QuickJS inside a Rust wrapper was considered but adds a second toolchain and maintenance surface for a hypothetical author pool; not justified given AI-assisted Rust accessibility.

## Context pointer

- 2026-09-16: T2 closed — WASM-only plugins (any `wasm32-wasip2` language, Rust recommended); no JS authoring path. Javy/QuickJS rejected: core-module output, void-void exports, one-shot invocation incompatible with stateful plugin lifecycle. AI-assisted Rust authoring makes the JS path unnecessary.
