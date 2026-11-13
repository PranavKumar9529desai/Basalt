/**
 * EditorLens tools: `lens_state`, `lens_widgets`.
 *
 * Read-only views over the recorder. Both delegate to `@workspace/editor/lens`
 * — the per-spec rollup lives in the package so the panel, the report and these
 * tools cannot disagree. Budgets are structural, because a debugging answer
 * that costs 50 KB of context is worse than no answer.
 */
import { lens } from "@workspace/editor/lens";
import { resolveActiveController } from "../../actions/activeEditor";
import { clampList } from "../output";

const NOT_ATTACHED =
  "Recording is off. Run the dev:lens command (or the EditorLens dock) before reproducing, then call again.";

function attachedView() {
  // The recorder's own view first: this tool must describe the editor being
  // debugged, not whichever pane happens to be focused.
  return lens.view() ?? resolveActiveController()?.getView() ?? null;
}

export function lensState(): unknown {
  const view = attachedView();
  if (!view) {
    return {
      attached: false,
      hint: "No editor view. Open a note, then run the dev:lens command to start recording.",
    };
  }
  const snapshot = lens.snapshot(view);
  return {
    attached: snapshot.attached,
    totals: snapshot.totals,
    measureSites: snapshot.measures,
    internals: snapshot.internals,
    flags: clampList(snapshot.flags, 10).items,
    specs: clampList(lens.specSummary()),
    hint: snapshot.attached ? undefined : NOT_ATTACHED,
  };
}

export function lensWidgets(args: { limit?: number }): unknown {
  const view = attachedView();
  if (!view) {
    return {
      attached: false,
      hint: "No editor view. Open a note, then run the dev:lens command to start recording.",
    };
  }
  const snapshot = lens.snapshot(view);
  // Full ledger reversed, then clamped: slicing first would make `total` lie
  // about how many events exist and hide rebuild storms.
  const events = clampList([...snapshot.widgetEvents].reverse(), args.limit);
  return {
    attached: snapshot.attached,
    specs: clampList(lens.specSummary(), args.limit),
    recentEvents: {
      items: events.items.map((event) => ({
        frame: event.frame,
        kind: event.kind,
        specId: event.specId,
        mode: event.mode,
        from: event.from,
      })),
      total: events.total,
      truncated: events.truncated,
    },
    flags: clampList(snapshot.flags, 10).items,
    hint: snapshot.attached ? undefined : NOT_ATTACHED,
  };
}
