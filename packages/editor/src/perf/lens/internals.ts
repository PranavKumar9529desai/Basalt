/**
 * Internals probe — the three failure modes CM swallows.
 *
 * 1. A crashed view plugin is deactivated silently (`PluginInstance.update`
 *    catches, logs, then nulls `spec`/`value`), so decorations just stop.
 * 2. `HeightOracle.heightSamples` grows per unseen 0.1px height and triggers a
 *    refresh each time — a wobbling widget is a layout loop with no error.
 * 3. The preview decoration set can be rebuilt without the document changing.
 *
 * All three need private state (`view.viewState`, `view.plugins`), so they live
 * behind one cast each and are read at snapshot time, never per frame.
 */
import type { DecorationSet } from "@codemirror/view";
import type { EditorView } from "@codemirror/view";
import { livePreviewField } from "../../preview/live-preview";

interface InternalView {
  viewState?: { heightOracle?: { heightSamples?: Record<string, boolean> } };
  plugins?: readonly { value?: unknown }[];
}

export interface LensInternals {
  heightSamples: number;
  crashedPlugins: number;
  decorationRanges: number;
}

const last = {
  heightSamples: 0,
  crashedPlugins: 0,
  decorationRanges: 0,
  decorations: null as DecorationSet | null,
  docLength: -1,
  selection: -1,
};

function internal(view: EditorView): InternalView {
  // `viewState` / `plugins` are not in the published types; they are the only
  // place CM records these conditions, and nothing here mutates them.
  return view as unknown as InternalView;
}

export function inspectInternals(view: EditorView): {
  internals: LensInternals;
  flags: string[];
} {
  const raw = internal(view);
  const heightSamples = Object.keys(
    raw.viewState?.heightOracle?.heightSamples ?? {},
  ).length;
  const crashedPlugins = (raw.plugins ?? []).filter(
    (plugin) => plugin.value === undefined || plugin.value === null,
  ).length;
  const decorations = view.state.field(livePreviewField, false)?.decorations ?? null;
  const decorationRanges = decorations?.size ?? 0;
  const docLength = view.state.doc.length;
  // Moving the caret legitimately re-reveals the syntax under it, so a
  // decoration change with a new selection is not churn.
  const selection = view.state.selection.main.head;

  const flags: string[] = [];
  if (crashedPlugins > 0) {
    flags.push(
      `plugin-crash: ${crashedPlugins} view plugin(s) deactivated — their decorations silently vanished`,
    );
  }
  if (last.docLength === docLength && heightSamples > last.heightSamples) {
    flags.push(
      `height-samples: +${heightSamples - last.heightSamples} new line heights with an unchanged document`,
    );
  }
  if (
    last.docLength === docLength &&
    last.selection === selection &&
    decorationRanges !== last.decorationRanges &&
    decorations !== last.decorations
  ) {
    flags.push(
      `decoration-churn: preview ranges ${last.decorationRanges} → ${decorationRanges} with an unchanged document`,
    );
  }

  last.heightSamples = heightSamples;
  last.crashedPlugins = crashedPlugins;
  last.decorationRanges = decorationRanges;
  last.decorations = decorations;
  last.docLength = docLength;
  last.selection = selection;

  return {
    internals: { heightSamples, crashedPlugins, decorationRanges },
    flags,
  };
}

export function resetInternals(): void {
  last.heightSamples = 0;
  last.crashedPlugins = 0;
  last.decorationRanges = 0;
  last.decorations = null;
  last.docLength = -1;
  last.selection = -1;
}
