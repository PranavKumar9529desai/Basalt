---
sidebar_position: 1
---

# DQL overview

DQL (Domain Query Language) is Basalt's query language: SQL-flavored queries
over notes, frontmatter properties, and task rows, executed in Rust against
the indexed vault.

This guide will cover the mental model — FROM/WHERE/SELECT/FROM clauses,
which sources exist (`notes`, `tasks`), and how a query travels from the
command palette to results.

- **Why:** [ADR-027 — DQL Query Engine](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/027-dql-query-engine.md)
- **Syntax:** [DQL syntax reference](../../reference/dql-syntax.md)
