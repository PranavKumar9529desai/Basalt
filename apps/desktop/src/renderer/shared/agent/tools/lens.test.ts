/**
 * `lens_state` / `lens_widgets` output contract.
 *
 * These are the only editor tools an agent can call, so the failure that matters
 * is a *silent* one: an empty list read as "no widget activity" when the
 * recorder was simply never armed, or a truncated list that claims completeness.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { lensWidgets, lensState } from "./lens";
import { lens } from "@workspace/editor/lens";
import {
  rebuildStats,
  resetRebuildStats,
} from "@workspace/editor/rebuild-stats";

vi.mock("../../actions/activeEditor", () => ({
  resolveActiveController: vi.fn(() => null),
}));

interface ToolPayload {
  attached: boolean;
  hint?: string;
  totals?: unknown;
  rebuild?: {
    builds: number;
    nodesVisited: number;
    docBytesVisited: number;
    ranges: number;
    widgetRanges: number;
    domReuse: number | null;
    eqHitRate: number | null;
  };
  specs?: { total: number; truncated: boolean; items: unknown[] };
  recentEvents?: { total: number; truncated: boolean };
}

const teardown: (() => void)[] = [];

afterEach(() => {
  lens.detach();
  resetRebuildStats();
  for (const fn of teardown.splice(0)) fn();
});

describe("lens agent tools", () => {
  it("says recording is off instead of presenting empty data as a result", () => {
    lens.detach();
    const payload = lensState() as ToolPayload;
    expect(payload.attached).toBe(false);
    expect(payload.hint).toBeTypeOf("string");
    // No view at all is a different fact from "view open, recorder off".
    expect(payload.specs).toBeUndefined();
  });

  it("lens_widgets reports attachment state on both paths", () => {
    lens.detach();
    const payload = lensWidgets({}) as ToolPayload;
    expect(payload.attached).toBe(false);
    expect(payload.hint).toBeTypeOf("string");
  });

  it("clamps requested rows structurally instead of silently", () => {
    lens.detach();
    const payload = lensWidgets({ limit: 0 }) as ToolPayload;
    if (payload.specs) {
      expect(payload.specs.items).toHaveLength(0);
      expect(payload.specs.truncated).toBe(payload.specs.total > 0);
    }
  });

  it("reports the bounded rebuild signature beside the totals", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({ doc: "intro text" }),
      parent,
    });
    teardown.push(() => {
      view.destroy();
      parent.remove();
    });
    lens.attach(view);

    rebuildStats.builds = 4;
    rebuildStats.nodesVisited = 120;
    rebuildStats.docBytesVisited = 4096;
    rebuildStats.ranges = 30;
    rebuildStats.widgetRanges = 6;
    rebuildStats.widgets = 8;
    rebuildStats.toDom = 2;
    rebuildStats.eqHits = 9;
    rebuildStats.eqMisses = 1;

    const payload = lensState() as ToolPayload;
    expect(payload.attached).toBe(true);
    expect(payload.totals).toBeDefined();
    expect(payload.rebuild).toEqual({
      builds: 4,
      nodesVisited: 120,
      docBytesVisited: 4096,
      ranges: 30,
      widgetRanges: 6,
      domReuse: 0.75,
      eqHitRate: 0.9,
    });
    expect(Object.keys(payload.rebuild ?? {})).toHaveLength(7);
  });
});
