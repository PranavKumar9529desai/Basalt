# ADR Violations Audit Report

This directory contains the machine-classified and human-verified ADR violations discovered across the Basalt codebase using the `jevify` classification workflow.

## Methodology

- **Engine:** `judge_batch` with frozen classification rubrics per cluster.
- **Scope:** 1,335 candidate units evaluated across frontend (`apps/tauri/src`, `packages/ui/src`, `packages/editor/src`) and backend (`apps/tauri/src-tauri/`, `crates/`, `plugins/`).
- **Escalation:** Flagged units (confidence `< 0.70` or `choice == "violation"`) were read directly and exact code lines verified against ADR contracts and CONVENTIONS.md.

## Summary of Findings

| Cluster | Key ADRs Evaluated | Total Scanned | Confirmed Violations | Report File |
|---|---|---|---|---|
| **UI & Styling** | ADR-001 (Theme Tokens), ADR-002 (UI Primitives) | 179 | 16 | [`01-ui-styling-violations.md`](./01-ui-styling-violations.md) |
| **Architecture & State** | ADR-004 (Store Architecture), ADR-031 (Boundaries) | 395 | 20 | [`02-architecture-state-violations.md`](./02-architecture-state-violations.md) |
| **Storage & I/O** | ADR-057 (Virtual Paths), ADR-063 (Write Choke-Point) | 307 | 13 | [`03-storage-io-violations.md`](./03-storage-io-violations.md) |
| **Editor & Markdown** | ADR-073 (ActiveDoc Coordinator), ADR-022 (Single Renderer) | 211 | 5 | [`04-editor-coordination-violations.md`](./04-editor-coordination-violations.md) |
| **Rust Backend** | ADR-023 (Error Hardening), ADR-069 (Search Concurrency) | 243 | 13 | [`05-rust-backend-violations.md`](./05-rust-backend-violations.md) |
