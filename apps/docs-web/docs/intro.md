---
sidebar_position: 1
---

# Basalt documentation

Basalt is an Obsidian-first, local-first desktop Markdown workspace for Linux,
macOS and Windows. It opens a normal folder on disk as a vault — plain
Markdown, `[[wikilinks]]`, YAML frontmatter, `.canvas`, `.kanban.md`,
`.excalidraw.md` and `.base` files — without conversion, an account or a cloud
service.

The desktop app is an Electron host with a native Rust engine loaded in-process
through Node-API. Parsing, indexing, search, queries, graph layout, writes and
vault state run in Rust; the workspace shell is vanilla TypeScript, and React
is confined to lazy vendor islands for drawing (Excalidraw) and canvas
(XYFlow). Rust is the source of truth and views pull on read, with no generic
frontend mirror store. Basalt is an independent project, not affiliated with
Obsidian.

## Start here

- [Install Basalt](./start-here/install.md) — prebuilt releases and the single
  source install path.
- [Your first vault](./start-here/first-vault.md) — the welcome launcher,
  creating a vault, recent vaults and drag-and-drop.
- [Coming from Obsidian](./start-here/coming-from-obsidian.md) — what opens
  as-is, what `.obsidian` import reads, and what does not run.
- [First five minutes](./start-here/first-five-minutes.md) — verified default
  shortcuts and a first workflow.
- [Compatibility and limits](./start-here/compatibility-and-limits.md) —
  supported formats, import behavior, platform and performance limits.

## Explore the docs

- **Guides** — [DQL](./guides/dql/overview.md), [Bases](./guides/bases.md),
  [Search](./guides/search.md), [Tasks](./guides/tasks/querying.md),
  [Kanban](./guides/kanban.md),
  [Calendar & daily notes](./guides/calendar.md),
  [Templates](./guides/templates.md), [Graph](./guides/graph.md),
  [Canvas](./guides/canvas.md), [Drawing](./guides/drawing.md),
  [Folder view](./guides/folder-view.md) and
  [Export & PDF](./guides/export.md).
- **Reference** — [DQL syntax](./reference/dql-syntax.md),
  [task queries](./reference/task-queries.md) and
  [settings](./reference/settings.md). The complete command catalog is
  `packages/commands/src/commands.json` in the repository.
- **Architecture** — [Layers](./architecture/layers.md),
  [registries](./architecture/registries.md),
  [lexicon](./architecture/lexicon.md),
  [Rust crates](./architecture/rust-crates.md),
  [styling](./architecture/styling.md) and
  [performance](./architecture/performance.md).

## Status and evidence

Basalt is pre-1.0 and actively developed. The latest published release is
v0.9.0; `main` may be ahead of it.

The performance bar is sub-16 ms typing, under 800 ms TTI and under 150 ms
search on 25,000-note vaults. Claims are evaluated at 25k notes or more, using
packaged builds and dated benchmark snapshots under `docs/benchmarks/` in the
repository; the archives include recorded trade-offs and open gates. There is
no committed measured Obsidian head-to-head benchmark yet, so these docs do not
claim an "N× faster than Obsidian" result. Decisions and rationale live in the
ADRs under `docs/adr/`; `ARCHITECTURE.md` is the system ownership map.

## Working on the code

```bash
bun install                              # workspace deps (includes this website)
bun run dev                              # Electron dev harness (vite + window)
bun run lint                             # oxlint + architecture, doc and token gates
bun run --cwd apps/desktop typecheck     # desktop TypeScript check
bun run --cwd apps/docs-web build        # build this Docs site
```

Contributor rules, verification branches and the finish contract are in
`AGENTS.md` and `CONVENTIONS.md` in the repository.
