/**
 * Sentinel — decides which frames are worth explaining.
 *
 * Triggers are causal, not merely "something changed": caret motion and window
 * scrolling legitimately change decorations in Basalt, so a detector keyed on
 * "decorations changed while doc unchanged" would fire constantly. What cannot
 * be legitimate is repeated DOM construction of the same widget identity across
 * consecutive frames, or CM's own measure loop spinning under a real update.
 */
import type { FrameRecord, WidgetEvent } from "./types";

export interface SentinelInput {
  frames: readonly FrameRecord[];
  events: readonly WidgetEvent[];
  /** CM's own warnings, captured while attached (dev builds only). */
  warnings: readonly string[];
}

export const LOOP_WARNING = /Measure loop restarted|Viewport failed to stabilize/;

export function evaluate(input: SentinelInput): string[] {
  const flags: string[] = [];

  // 1. Same widget identity rendered to DOM in 3+ consecutive frames.
  const streaks = new Map<string, { frame: number; count: number }>();
  for (const event of input.events) {
    if (event.kind !== "toDom") continue;
    const id = `${event.specId}\u0000${event.key}`;
    const prev = streaks.get(id);
    if (prev && event.frame === prev.frame + 1) {
      prev.frame = event.frame;
      prev.count += 1;
      if (prev.count === 3) {
        flags.push(
          `widget-churn: ${event.specId} key=${event.key.slice(0, 18)} rebuilt 3 frames running`,
        );
      }
    } else {
      streaks.set(id, { frame: event.frame, count: 1 });
    }
  }

  // 2. More widget DOM built than destroyed, per spec. CM keeps a widget's DOM
  //    while its identity survives, so a large positive balance means either a
  //    real leak or widgets leaving the window without teardown.
  const domBySpec = new Map<string, number>();
  for (const event of input.events) {
    if (event.kind === "toDom") {
      domBySpec.set(event.specId, (domBySpec.get(event.specId) ?? 0) + 1);
    } else if (event.kind === "destroy") {
      domBySpec.set(event.specId, (domBySpec.get(event.specId) ?? 0) - 1);
    }
  }
  for (const [specId, balance] of domBySpec) {
    if (balance > 32) {
      flags.push(
        `widget-dom-leak: ${specId} built ${balance} more DOM roots than it destroyed`,
      );
    }
  }

  // 3. A frame where the measure phase re-ran the view without real input.
  for (const frame of input.frames) {
    // A single measure update is normal (image decode, widget settle); the loop
    // signal is CM re-running the measure phase repeatedly in one frame.
    if (frame.measureUpdates > 2 && frame.measureUpdates > frame.updates * 2) {
      flags.push(
        `measure-loop: frame ${frame.frame} ran ${frame.measureUpdates} measure updates for ${frame.updates} dispatch updates`,
      );
    }
    if (
      frame.updates > 4 &&
      frame.docChanges === 0 &&
      frame.selectionSets === 0
    ) {
      flags.push(
        `update-storm: frame ${frame.frame} ran ${frame.updates} updates with no doc/selection change`,
      );
    }
  }

  // 4. CM itself said the layout did not converge.
  for (const warning of input.warnings) {
    if (LOOP_WARNING.test(warning)) flags.push(`cm-warning: ${warning}`);
  }

  return [...new Set(flags)];
}
