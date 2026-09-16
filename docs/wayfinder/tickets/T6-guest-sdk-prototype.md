---
id: T6
type: prototype
status: open
assignee: pranav
blocked_by:
created: 2026-09-16
map: ../plugin-system-map.md
---

# T6 — Guest SDK: minimal plugin authoring experience

## Question

What is the smallest plugin a Rust author can write against `basalt:plugin@0.1.0`?

Build a throwaway sample plugin (command + settings + one ribbon icon) using the generated guest bindings — the companion `basalt-plugin-sdk` crate (guest bindings + helpers, lockstep with the WIT world). Measure:

- Source lines for the sample
- Build command (`cargo build --target wasm32-wasip2`)
- Component size
- What a `cargo new`-style scaffold looks like

**Resolve:** the SDK crate shape, the minimal sample plugin, and the author-facing quickstart the repo will document. Note: editor surfaces depend on the T4 bridge outcome — the sample stays command/settings/ribbon until then.

## Resolution

*(filled when worked — prototype session, user reacts to the artifact)*

## Context pointer

*(one-line gist appended to map Decisions so far upon close)*