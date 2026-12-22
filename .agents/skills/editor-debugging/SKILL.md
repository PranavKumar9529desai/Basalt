---
name: editor-debugging
description: "Debug a Basalt editor bug or slowdown with the app's own tooling: lens_* recorder tools for structure, agent:profile for CPU/DOM cost, the layout probe for measure cost. Use when a note renders wrong, a block widget re-renders, or typing lags."
---

# Debugging the editor

For general UI timing, forced layout, React commit and flicker diagnosis on any
surface, start with the `ui-bottleneck-diagnosis` skill. The instruments below
are the editor-specific layer.

The editor has its own instruments. Pick the axis first; using the wrong one is
why these bugs take hours.

| Question | Tool | What it cannot tell you |
|---|---|---|
| "Which widget re-renders / leaks DOM?" | `agent:call lens_widgets` | CPU cost |
| "What did the preview emit for this line?" | `agent:call preview_state` | painted pixels |
| "Why didn't syntax reveal on click or arrow key?" | `agent:call preview_state` (`focus.built` vs `focus.dom`, `concealed`, `cursor.marks`), then `editor_select`, `editor_move`, `preview_reflow` | whether the window had OS focus (Wayland probes stall; see Rules) |
| "Is a marker concealed / atomic?" | `agent:call preview_state`, then `agent:call editor_select` to move the caret | DOM geometry |
| "Did this keystroke rebuild everything?" | `agent:call lens_state` | why the walk ran |
| "Which spec burns CPU?" | `bun run agent:profile --tool cpu` | which note range |
| "Did a window add nodes/listeners?" | `--tool dom` | which widget |
| "Did typing force layout?" | `--tool layout`, `dev:editor-benchmark-layout` | which rule |
| "Is the parse tree wrong / stale?" | the EditorLens panel's tile table (`lens.docView`) | cost |
| "Is the note's markdown broken?" | `parseMarkdown` fixture in `packages/editor/tests` | anything runtime |
| "Bytes of this note in memory?" | Rust side (`VaultDb`, note-open trace) | V8 numbers — CDP cannot see it |
| "Reproduce typing/scroll in a large note?" | `agent:call editor_type` / `editor_scroll` (with `vault_fixture`) | aggregate CPU profile |
| "Any height drift, leaked widgets, or focus traps?" | `agent:call editor_dom_audit` | per-frame timing |
| "One-shot perf scorecard for a change?" | `agent:call editor_perf_gate` or `agent:run scripts/agent/scenarios/editor-perf-gate.ts` | line-by-line CPU hotspots |

## Order of operations

0. **Start from the decoration build when the question is "what renders".**
   `agent:call preview_state` returns the live-preview build for the active (or
   named) editor: focus built vs dom, decoration counts, every concealed range
   with its document text and atomic flag, and any overlapping replaces. It
   inspects both tiers in one pass: Tier 1 (`InlineRevealPlugin` inline
   decorations + inline `atomicRanges`) and Tier 2 (`livePreviewField` block
   widgets + block `atomicRanges`), so a `StateField`-vs-`ViewPlugin` desync is
   surfaced directly instead of showing up as a mystery gap.
   `agent:call editor_select '{"line":N,"focus":true}'` moves the caret the way
   a user would; `tab_activate` mounts a deferred tab first. A concealed range
   is a widget-less replace, so the DOM has nothing to query — this is the only
   honest source. The loop and its payload contract are in the
   `basalt-agent-tools` skill.

1. **Reproduce with the recorder armed.** Palette `dev:lens` (or the EditorLens
   dock), then reproduce, then read:
   - `lens_state` — dispatch vs measure-phase updates, doc changes, signals
     (`widget-churn`, `measure-loop`, `update-storm`, `plugin-crash`,
     `height-samples`, `decoration-churn`), measure requests by site.
   - `lens_widgets` — per-spec `constructs / toDOM / updateDOM / destroys /
     eqHits / eqMisses / domBalance`, plus the same rebuild block as
     `lens_state` (nodes visited, bytes materialised, ranges, reuse). A `toDOM`
     count that tracks keystrokes is wasted DOM work; a positive `domBalance`
     is a leak.
2. **Only then measure cost.** `bun run agent:profile --tool cpu --ms 2000`
   while reproducing. A CPU profile is aggregate: V8 reports the shared
   `BlockWidget` function for every spec, so per-spec cost comes from
   `lens_widgets` (`toDomMs`, `avgToDomMs`) instead. An `idle 100%` capture means
   nothing ran — reproduce while it samples.
3. **Layout questions go to the probe.** `dev:editor-benchmark-layout` reports
   per-keystroke dispatch/frame, DOM reuse, `eq` hit rate, ranges emitted and
   requests-by-site across 4 KB → 1 MB documents. Compare shapes, never absolute
   milliseconds across machines.

## Rules that keep results honest

- **Boot the bench bin for numbers.** Dev builds inflate everything (HMR,
  unminified React). `bun run build:debug:quick:bench` for anything you will
  quote; `console` is dropped there, so read reports from disk, not the console.
- **Never a DOM dump.** `app_state` is ~1.7 KB; a DOM dump of the same question
  measured 350 KB and answers less. If a tool cannot express the question, add a
  tool — do not script `Runtime.evaluate`.
- **Selection is not churn.** Moving the caret legitimately re-reveals syntax, so
  decoration changes with a new selection are expected; the sentinel excludes
  them. Do not "fix" that flag.
- **One measure update is normal.** Image decode and widget settle each cause a
  single post-transaction measure. A loop is 3+ in one frame.
- **A profiled run is not a baseline.** Sampling perturbs timing; never compare a
  profiled window against a non-profiled one.
- **Per-view, not per-vault.** Lens describes one attached editor. Questions about
  many notes belong to search/indexing tools and the Rust benchmarks.
- **`lens_state` totals before attaching are stale**, and the tool says so
  (`attached: false`). Attach, reset, then reproduce.
- **On Wayland, an occluded or unfocused window stalls probes.** `editor_move`,
  `editor-lens-probe` and `preview_reflow` are rAF-driven; `editor-reveal` waits
  on OS focus. Occluded or unfocused, they hang or time out. That is the window,
  not a renderer hang: `preview_state` still answers in ~3 ms when the renderer
  is healthy.

## Escalation

If structure and cost are both clean and the bug remains: it is either app
wiring (tab/pane/save layer) or the Rust core. Use `app_state`/`list_tabs` for
the first and the note-open trace plus Rust benchmarks for the second. Do not
keep collecting editor numbers.
