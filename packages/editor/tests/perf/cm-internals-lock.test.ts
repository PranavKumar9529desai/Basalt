/**
 * CodeMirror internals lock.
 *
 * EditorLens reads four things that are not in `@codemirror/view`'s published
 * types: `view.docView.tile`, `view.viewState.heightOracle.heightSamples`,
 * `view.plugins[].value`, and the preview field's decoration set. If a CM
 * upgrade renames any of them, every lens snapshot would silently report `0`
 * instead of failing — a debugger that lies is worse than no debugger.
 *
 * This test exists so that upgrade fails loudly, in one place, with a message
 * that says what to fix.
 */
import { describe, expect, it } from "vitest";
import { EditorView } from "@codemirror/view";
import { inspectInternals } from "../../src/perf/lens/internals";
import { docViewSnapshot } from "../../src/perf/lens/docview";
import { livePreviewField } from "../../src/preview/live-preview";
import { LENS_TABLE_DOC, mountLensView } from "../_helpers/lens-view";

const UPGRADE_HINT =
  "CodeMirror internals moved — update packages/editor/src/perf/lens/{docview,internals}.ts " +
  "and this test together. Do not delete the assertion: a silent 0 is a lying snapshot.";

interface InternalView {
  docView?: { tile?: { dom?: Node; children?: readonly unknown[] } };
  viewState?: { heightOracle?: { heightSamples?: Record<string, boolean> } };
  plugins?: readonly { spec?: unknown; value?: unknown }[];
}

function internal(view: EditorView): InternalView {
  return view as unknown as InternalView;
}

describe("CodeMirror internals the lens depends on", () => {
  it("exposes the docView tile tree the snapshot walks", () => {
    const { view, host } = mountLensView();
    try {
      const tile = internal(view).docView?.tile;
      expect(tile, UPGRADE_HINT).toBeDefined();
      expect(tile?.dom, UPGRADE_HINT).toBe(view.contentDOM);
      expect(Array.isArray(tile?.children), UPGRADE_HINT).toBe(true);
      expect(tile?.children?.length ?? 0, UPGRADE_HINT).toBeGreaterThan(0);

      const { nodes } = docViewSnapshot(view);
      expect(nodes.length, UPGRADE_HINT).toBeGreaterThan(0);
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("exposes the height-sample table used for line-height drift", () => {
    const { view, host } = mountLensView();
    try {
      const samples = internal(view).viewState?.heightOracle?.heightSamples;
      expect(samples, UPGRADE_HINT).toBeDefined();
      expect(typeof samples, UPGRADE_HINT).toBe("object");
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("exposes the view-plugin list, including a live plugin value", () => {
    const { view, host } = mountLensView();
    try {
      const plugins = internal(view).plugins;
      expect(Array.isArray(plugins), UPGRADE_HINT).toBe(true);
      expect(plugins?.length ?? 0, UPGRADE_HINT).toBeGreaterThan(0);
      // A live value is what makes `crashedPlugins` meaningful: null means CM
      // deactivated a plugin after an exception.
      expect(
        (plugins ?? []).some((plugin) => plugin.value !== null),
        UPGRADE_HINT,
      ).toBe(true);
    } finally {
      view.destroy();
      host.remove();
    }
  });

  it("keeps the preview decorations reachable from state (attribution source)", () => {
    const { view, host } = mountLensView(LENS_TABLE_DOC);
    try {
      const field = view.state.field(livePreviewField, false);
      expect(field, UPGRADE_HINT).toBeDefined();
      expect(field?.decorations.size ?? 0, UPGRADE_HINT).toBeGreaterThan(0);

      const { internals } = inspectInternals(view);
      expect(internals.decorationRanges, UPGRADE_HINT).toBe(field?.decorations.size);
    } finally {
      view.destroy();
      host.remove();
    }
  });
});
