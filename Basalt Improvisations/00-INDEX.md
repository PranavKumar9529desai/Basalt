# Basalt Improvisations

Comparison documents: **Obsidian 1.14.4 (recovered bundle) → Basalt**, written to
replace the manual "open both apps, notice something, prompt an agent" loop with
a mechanical, cumulative record.

Every document here answers the same four questions for one domain:

1. What does Obsidian actually do? _(with a file:line anchor)_
2. What does Basalt actually do? _(with a file:line anchor)_
3. What does the user perceive differently?
4. What should we change, at which layer, and in what order?

Read [`01-METHOD.md`](./01-METHOD.md) before contributing a document.

## Document register

| #   | Document                       | Domain                                                                                   | Status                        |
| --- | ------------------------------ | ---------------------------------------------------------------------------------------- | ----------------------------- |
| 00  | `00-INDEX.md`                  | this file                                                                                | living                        |
| 01  | `01-METHOD.md`                 | method, evidence classes, guardrails                                                     | living                        |
| 02  | `02-token-crosswalk.md`        | design tokens: coverage, scales, theme model                                             | **Phase A complete**          |
| 03  | `03-editor-core.md`            | editor capability inventory (what exists, anchored)                                      | complete                      |
| 04  | `04-editor-implementation.md`  | editor internals: pipeline, scheduling, reveal rules, widget lifecycle, modes, save path | **Phase A complete (pass 1)** |
| 04b | `04b-editor-render-rules.md`   | per-construct concealment/reveal rules per markdown construct                            | **next**                      |
| 05  | `05-construct-rules.md`        | per-construct reveal/emit/style rules; 1 of 24 resolved                                  | **in progress**               |
| 05b | `05b-editor-typography.md`     | type scale, line height, heading rhythm, cell density                                    | planned                       |
| 06  | `06-theming.md`                | themepicker, theme switching, contrast, light/dark differentiation                       | planned                       |
| 07  | `07-tables.md`                 | table rendering, sizing, drag handles, selection                                         | planned                       |
| 08  | `08-lists-callouts-code.md`    | lists, callouts, code blocks, blockquotes                                                | planned                       |
| 09  | `09-embeds-mermaid-math.md`    | embeds, mermaid layout, math                                                             | planned                       |
| 10  | `10-links-autocomplete.md`     | wikilinks, aliases, suggest, unresolved links                                            | planned                       |
| 11  | `11-properties-frontmatter.md` | frontmatter/properties: storage, editing UI, types                                       | planned                       |
| 12  | `12-search-explorer.md`        | search pane, file explorer, backlinks, tags                                              | planned                       |
| 13  | `13-tabs-panes-settings.md`    | tab strip, splits, settings UI, hotkeys, palette                                         | planned                       |
| 14  | `14-plugins.md`                | plugin runtime, lifecycle, API surface                                                   | planned                       |
| 15  | `15-graph-canvas.md`           | graph, canvas                                                                            | planned                       |
| 16  | `16-export-print.md`           | PDF/print/HTML export                                                                    | planned                       |

Order is "what a user hits first", not alphabetical. Each document is
independent: one domain, one agent, one file.

## Phases

```mermaid
flowchart LR
  A["A · mechanical index<br/>scripts/compare/*"] --> B["B · per-domain docs<br/>read-only, evidence-anchored"]
  B --> C["C · implementation<br/>batched by root cause"]
```

**A — mechanical index.** Scripts that parse both codebases and emit
deterministic data plus generated tables. No agents, no judgement. Only then do
questions have cheap answers. `02` is the first output of this phase.

**B — per-domain documents.** One agent per document, read-only against Basalt
(no edits, no fixes — that is what caused the earlier fixation). Every claim
carries an anchor on both sides or is marked `[U]`.

**C — implementation.** Fixes batched by shared root cause across documents
(e.g. one spacing-scale change that resolves findings in `04`, `06`, and
`12` at once), each verified with the repository's behavioral-probe rule.

## Machine data

`data/` holds the parsed inventories the documents cite. Regenerable, never
hand-edited:

| File                         | Contents                                                                   |
| ---------------------------- | -------------------------------------------------------------------------- |
| `data/obsidian-tokens.json`  | every app-owned custom property: selector, value, source line              |
| `data/basalt-tokens.json`    | every `--sat-*` token with all definition sites                            |
| `data/token-crosswalk.json`  | per-family coverage, gaps, unclassified tokens                             |
| `data/editor-crosswalk.json` | 40 editor capabilities with anchors on both sides + CM6 mechanism presence |

## What the RE bundle gives us

`/home/pranav/Projects/obsidian-bundle-recovered` (Obsidian 1.14.4) is the
reference corpus — deobfuscated with real identifiers, not minified soup. Entry
points, so no document re-reads 7 MB:

| Need                          | Use                                                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Where is symbol X defined?    | `plan/symbol-index.json` (524 exports → line)                                                                   |
| Which module owns behavior Y? | `plan/MODULE-CATALOG.md` (367 modules)                                                                          |
| What API does a plugin see?   | `plan/api-crosswalk.json` (312 declarations → impl)                                                             |
| CSS/token evidence            | `recovered/inputs/app-1.14.4.css` (668 KB)                                                                      |
| Editor architecture           | `subsystems/{editor-core,live-preview,markdown-view,parser-syntax,markdown-renderer}/README.md` + `evidence.md` |
| CM6 composition               | ⚠️ `topic-traces/*.json` are **empty** (`node_count: 0`, `unknown_count: 119857`) — do not cite them            |

Both apps run CodeMirror 6, so editor findings are near-symmetric: same DOM
conventions (`.cm-*`), same extension model.
