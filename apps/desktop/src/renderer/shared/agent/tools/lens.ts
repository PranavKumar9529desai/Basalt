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

/**
 * Arm or disarm the recorder. The skill's first step is "reproduce with the
 * recorder armed"; without this the agent can only read a recorder a human
 * armed. Mirrors the `dev:lens` command body (attach + replay), so the two
 * paths cannot diverge.
 */
export function lensArm(args: { on: boolean; reset?: boolean }): unknown {
  if (args.on) {
    const view = attachedView();
    if (!view) throw new Error("lens_arm: no editor view; open a note, then retry");
    lens.attach(view);
    lens.replay.start();
    if (args.reset === true) {
      lens.reset();
    }
  } else {
    lens.detach();
    lens.replay.stop();
  }
  return { attached: lens.isAttached(), reset: args.on && args.reset === true };
}

/** Divide the rebuild counters by the keystrokes Lens actually observed, so a
 *  live instance can show cost per keystroke without a second counter store.
 *  `lens.reset()` clears both windows together, keeping the denominator honest. */
function perKeystroke(snapshot: ReturnType<typeof lens.snapshot>) {
  const keystrokes = snapshot.totals.docChanges;
  const per = (total: number) => (keystrokes > 0 ? total / keystrokes : 0);
  return {
    keystrokes,
    buildsPerKey: per(snapshot.rebuild.builds),
    rangesPerKey: per(snapshot.rebuild.ranges),
    docBytesPerKey: per(snapshot.rebuild.docBytesVisited),
  };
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
    rebuild: snapshot.rebuild,
    perKeystroke: perKeystroke(snapshot),
    measureSites: snapshot.measures,
    phaseSpans: clampList(snapshot.phaseSpans, 10).items,
    internals: snapshot.internals,
    flags: clampList(snapshot.flags, 10).items,
    specs: clampList(snapshot.specSummary),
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
    rebuild: snapshot.rebuild,
    specs: clampList(snapshot.specSummary, args.limit),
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
    phaseSpans: clampList(snapshot.phaseSpans, 10).items,
    hint: snapshot.attached ? undefined : NOT_ATTACHED,
  };
}
