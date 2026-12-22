---
name: ui-bottleneck-diagnosis
description: "Diagnose UI jank, lag, flicker, layout shift, forced layout, unexpected React commits, DOM churn or probe evidence in any Basalt surface. Gives the generic frame/phase/attribution vocabulary and reasoning loop; use before optimizing or when a probe shows a slow or unstable frame."
---

# Diagnosing a UI bottleneck

Turn "this feels slow or flickers" into a named cost with an owner: which phase
of the frame spent the time, which code or state change caused it, and what
evidence supports that claim. Optimize only after the cause is named.

This is a reasoning model, not a recipe. Instruments and fields below are
examples of evidence classes; inspect the live tool output for the exact schema
and use whichever signals apply to the surface. Do not assume a surface, action
or fix from this document.

## Vocabulary

**Timing**
- **frame gap** — time between consecutive `requestAnimationFrame` callbacks.
  At 60 Hz the budget is 16.7ms; sustained gaps beyond it are dropped frames.
  Compare reactions against the frame timeline, not against wall-clock totals.
- **synchronous phase** — work needed to produce the DOM change before paint:
  event handling, state updates, rendering, commits, DOM writes.
- **post-paint / deferred phase** — microtasks, `requestAnimationFrame`
  callbacks, effects, timers and IPC replies that land after the action. A clean
  synchronous phase can still feel delayed if work arrives frames later.
- **warmup** — first run pays mount, compile and cache costs. Separate it from
  steady-state repeats.
- **long task / long animation frame** — main-thread work exceeding 50ms.
  Long-animation-frame entries carry the script attribution and forced
  style/layout time for those frames; shorter frames need other evidence.

**Rendering pipeline**
- **script** — JS execution: handlers, React render/commit, stores, reads.
- **style recalc** — recomputing matched styles after DOM or class changes.
- **layout** — computing geometry; often triggered lazily when geometry is read
  or painted.
- **paint** — producing paint records/display lists; **composite** — layerizing
  and rasterizing.
- **style/layout invalidation** — a change dirtied style or geometry; tracing
  can show the reason and the node.
- **layout read** — any call that can force layout (`getBoundingClientRect`,
  `getClientRects`, `getComputedStyle`, `offset*`, `client*`, `scroll*`).
  A read is not automatically a bug: a **clean read** is fine, while a
  **forced synchronous layout** occurs when a read runs while layout is dirty.
  **Layout thrash** is alternating writes and reads so each read forces layout.
  Look for reads inside an action's synchronous phase or in a read-write loop,
  and use call-site stacks plus owner, not a raw count alone.

**React and DOM**
- **render vs commit** — render computes; commit mutates DOM. Check which
  components committed, whether they mounted or updated, and whether commits
  land in the synchronous phase or after paint.
- **commit scope** — how much of the tree a commit touched. A leaf commit is
  different from a root-wide commit; extra commits per action are suspects.
- **mount churn** — components or DOM nodes recreated where an update would do.
  Watch mounts, node identity changes and replaced inputs.
- **mutation contract** — the DOM mutations an action plausibly needs. Compare
  observed mutations against targets, attributes and deltas; treat changes
  outside the contract as questions, not automatic verdicts. A valid action may
  legitimately update chrome elsewhere.
- **mutation summary** — collapsed target/attribute/delta counts are raw
  evidence. Read old/new values and class token deltas to distinguish intended
  swaps from incidental writes, and remember a summary can be truncated.
- **IPC** — host round trips in the window. A slow frame with low script cost
  can be waiting on or resuming from host work.

**Flicker taxonomy**
- **geometry shift** — node movement/resize; `layout-shift` entries name sources
  and before/after rects. Read raw entries including `hadRecentInput`; CLS-style
  scores that ignore input shifts are not the right measure for probes.
- **visibility flash** — opacity/visibility/display toggles across frames.
- **stale or wrong frame** — old content painted after the action should have
  replaced it, or a new state shown before its data is ready.
- **blank/loading frame** — a frame with an empty target area.
- **remount/replacement** — node or component identity is destroyed/recreated,
  often taking focus or scroll with it.
- **animation interference** — CSS transitions/WAAPI overlapping a state change
  and delaying settle or adding render work.

**Measurement hygiene**
- **probe effect** — instrumentation itself can force layout or add mutations.
  Account for probe-owned reads and avoid per-frame geometry sampling when
  measuring timing.
- **bounded window** — arm instrumentation for one action and stop it. Long
  global instrumentation perturbs what it measures.
- **probe vs benchmark** — a live probe identifies a cause on a dev instance;
  a packaged benchmark establishes comparable cost. Do not quote dev probe
  timings as benchmark results.

## Reasoning loop

1. **Reproduce one action** on a live dev/bench instance with a probe. Confirm
   frames actually ran (for example `rafSamples >= 2`) and the intended action
   occurred. A hidden/unfocused window or failed setup invalidates timing.
2. **Start from frames.** If frame gaps are clean but the result is visibly
   wrong, it is a state/visual bug: look at geometry, visibility, content and
   remount evidence rather than CPU time.
3. **Split the slow frame by phase.** Compare script, style recalc, layout,
   paint, layers, IPC and task metrics from the available probe or profile
   output. Let the dominant phase narrow the search; do not assume script is the
   cause because JS is easy to see.
4. **Attribute the dominant phase.** Combine evidence classes as needed:
   - call-site stacks for layout reads, and whether reads sit in the action's
     synchronous phase or after writes;
   - mutation summaries for what was dirtied, which attributes/classes changed
     and whether changes fall outside expectations;
   - React commit names/counts/mounts and sync vs post-paint placement;
   - layout-shift entries for moved/resized sources;
   - long-animation-frame script attribution, styles/layout time and invoker;
   - trace invalidation reasons and layer/paint summaries;
   - IPC timeline for host costs;
   - CPU/DOM profiles and editor-specific recorders for aggregate or
     structure-specific questions (see `editor-debugging` for editor tools).
5. **Name the hypothesis** as a cost with an owner: what phase, what code or
   state change, what evidence. Check alternative explanations before editing.
6. **Verify with one change.** Re-run the same warmup, action and window. Check
   frame gaps *and* phase metrics: removing one cost while adding another is a
   trade. For visual claims use screenshots/`Witness`; for release cost use the
   packaged benchmark process, not a probe.

## Instruments and when to reach for them

- **`frame_probe`** — timing summary, frame gaps, per-step DOM/geometry
  signatures, IPC and generic observation evidence around one action.
- **`paint_probe`** — trace-derived paint/layout/style cost, layer count and
  invalidation reasons; slightly heavier, compare repeats.
- **`react_probe`** — named React commits, mounts and input identity when React
  is a suspect or when commits contradict expectations.
- **`agent:profile`** — aggregate CPU self-time, DOM node/listener deltas and
  layout counters over a longer capture window.
- **`layout_audit` / `editor_dom_audit` / `lens_*`** — structural or
  editor-specific evidence when the question is geometry integrity or editor
  recorder state, not frame timing.
- **`screenshot` / `Witness`** — visual confirmation for humans; a recording
  does not establish timing numbers.
- **Script mode** — run several probes/checks in one connection and report only
  verdicts; use the shared scratch area for exploratory scripts that no tool
  covers yet.

Inspect `agent:list` for the authoritative surfaces, actions, schemas and field
names. Tool output is evidence to interpret; a zero or clean field from the
wrong window proves nothing.

## Rules

- **Measure before optimizing and re-measure after.** Do not delete motion,
  reads or transitions just to silence an observation; verify both the metric
  and the UI behavior.
- **A count is not a verdict.** Distinguish clean work from forced work, expected
  mutations from foreign ones, and required renders from churn using context,
  stacks and targets.
- **Confirm validity before trusting a number.** Check foreground window,
  warmup, sample count, non-empty action steps and whether the probe itself
  perturbed the frame.
- **State evidence strength.** A probe is diagnostic evidence; a paired packaged
  benchmark is required for comparable performance claims.
- **Keep the model general.** This skill describes browser/UI evidence classes
  and a reasoning loop; surface-specific mechanics belong in the relevant code
  and tool docs.
