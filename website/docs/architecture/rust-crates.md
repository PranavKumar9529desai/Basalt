---
sidebar_position: 4
---

# Rust crates

Heavy compute lives in Rust: parsing, indexing, search (Tantivy + Nucleo),
graph/canvas simulation, DQL execution, frontmatter — each in its own crate
under `crates/`.

This guide will cover the crate map, what talks to what, and where a new
compute concern belongs.

- **Why:** [ADR-009 — Rust Crate Restructure](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/009-rust-crate-restructure.md) · [ADR-007 — TS/Rust Split](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/007-typescript-rust-responsibilities.md)
