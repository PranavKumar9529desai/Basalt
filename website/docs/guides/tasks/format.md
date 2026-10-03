---
sidebar_position: 1
---

# Task format

Basalt tasks live inline in Markdown using a signifier set compatible with
Obsidian's Tasks/Dataview conventions: checkbox states, due/start/scheduled
dates, recurrence rules, and priority markers — all parsed by a zero-AST
scanner in Rust.

This guide will cover writing tasks, the full signifier vocabulary, and how
vaults without existing task syntax get started.

- **Why:** [ADR-048 — Native Task Management System](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/048-native-task-management-system.md)
- **Syntax:** [Task signifiers reference](../../reference/task-signifiers.md)
