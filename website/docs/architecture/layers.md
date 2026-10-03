---
sidebar_position: 1
---

# Layers

The codebase is four layers with downward-only dependencies and no cycles:

| Layer | Location | Responsibility |
| --- | --- | --- |
| Routes/Shell | `routes/`, `app-shell/` | Layout composition, cross-feature wiring |
| Shared | `shared/` | Orchestration across 2+ features |
| Features | `features/` | One domain each; never import each other |
| Packages | `packages/` | Primitives + registries; no business state |

The litmus test: *could this render in an empty `index.html` with zero
backend?* — that decides the layer.

- **Why:** repo `AGENTS.md §1`; conventions in `CONVENTIONS.md`.
- **Decision record:** [ADR-018 — Registry-Driven Workbench](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/018-registry-driven-workbench.md)
