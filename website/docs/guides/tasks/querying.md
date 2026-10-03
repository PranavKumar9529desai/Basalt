---
sidebar_position: 2
---

# Querying tasks

Tasks are queried through DQL — Basalt's query language over notes and task
rows. Queries filter, sort, and group tasks across the vault, and can be
saved into task views.

This guide will cover writing task queries, common recipes (today's work,
overdue across a project, this week's priorities), and where queries run
(Rust, indexed).

- **Why:** [ADR-048 — Native Task Management System](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/048-native-task-management-system.md)
- **Syntax:** [DQL syntax](../../reference/dql-syntax.md) · [Task queries](../../reference/task-queries.md)
- **Engine:** [DQL guide](../dql/overview.md)
