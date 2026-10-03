---
sidebar_position: 3
---

# Execution

Queries execute in `basalt-tables`: parsing → planning → execution over
indexed page rows, with expression folding, sort pushdown, and vault-path
resolution.

This guide will cover what runs where (parse vs execute), why queries stay
fast on 25k-note vaults, and how to read query plans when tuning.

- **Why:** [ADR-045 — DQL Execution & Optimization](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/045-dql-query-engine-execution-and-optimization.md)
- **Crates:** [Rust crates architecture](../../architecture/rust-crates.md)
