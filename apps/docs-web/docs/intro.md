---
sidebar_position: 1
---

# Basalt

Basalt is an Obsidian-first, local-first desktop Markdown workspace: an
Electron host with a native Rust engine loaded in-process (Node-API), a vanilla
TypeScript workspace shell, and lazy vendor islands for drawing and canvas. It
is built for power users with huge vaults. The bar is
sub-16ms input latency, &lt;800ms TTI, and &lt;150ms search on 5k notes — every
change is measured against that feel.

## What's here

- **[Guides](./guides/tasks/format.md)** — how to use Tasks, DQL, Bases,
  search, graph, canvas, drawing, folder view, and the rest of the feature set.
- **[Reference](./reference/dql-syntax.md)** — syntax: task signifiers, DQL
  grammar, commands, settings.
- **[Architecture](./architecture/layers.md)** — how the codebase is put
  together: the layering model, registries, lexicon, Rust crates.

## Source of truth

ADRs in
[`docs/adr/`](https://github.com/PranavKumar9529desai/Basalt/tree/main/docs/adr)
record _why_ decisions were made; these docs curate _how to use_ and _how it
fits together_, and link back rather than copy. Dated 25,000-note benchmark
snapshots live in
[`docs/benchmarks/`](https://github.com/PranavKumar9529desai/Basalt/tree/main/docs/benchmarks).

## Working on the code

```bash
bun install        # workspace deps (includes this website)
bun run dev        # Electron dev harness (vite + window)
bun run lint       # oxlint
cd apps/desktop && bun run typecheck
```

Full rules live in the repo's `AGENTS.md` and `CONVENTIONS.md`.
