---
sidebar_position: 2
---

# Registries

The workbench is registry-driven: views, leaves, commands, settings, and
plugin leaf-kinds are all registered declaratively, and the shell renders
whatever the registries contain.

This guide will cover each registry, its contract, and how plugins extend
registries at runtime (including dynamic leaf types).

- **Why:** [ADR-018 — Registry-Driven Workbench](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/018-registry-driven-workbench.md) · [ADR-057 — Dynamic Leaf Types](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/057-dynamic-plugin-leaf-types.md)
