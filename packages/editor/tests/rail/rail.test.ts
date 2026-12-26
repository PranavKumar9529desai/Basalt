import { describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createSubpathRecognizer } from "../../src/preview/subpath";
import {
  buildRailSnapshot,
  headingsRailProvider,
  railControllerFor,
  railExtension,
  resolveActiveRailItem,
} from "../../src/rail";
import type {
  DocumentItemScan,
  RailConfig,
  RailProvider,
} from "../../src/rail/types";

const SCAN: DocumentItemScan = {
  items: [
    { kind: "heading", label: "First", depth: 1, line: 1 },
    { kind: "heading", label: "Head", depth: 2, line: 2 },
    { kind: "heading", label: "Sub", depth: 3, line: 4 },
  ],
};

describe("rail snapshot model", () => {
  it("orders heading items by source line", () => {
    const snapshot = buildRailSnapshot([headingsRailProvider], SCAN);
    expect(snapshot.activeItemId).toBeNull();
    expect(
      snapshot.items.map((item) => [
        item.label,
        item.depth,
        item.anchor.line,
      ]),
    ).toEqual([
      ["First", 1, 1],
      ["Head", 2, 2],
      ["Sub", 3, 4],
    ]);
  });

  it("skips throwing providers and tolerates empty scans", () => {
    const broken: RailProvider = {
      id: "broken",
      collect: () => {
        throw new Error("boom");
      },
    };
    const snapshot = buildRailSnapshot(
      [broken, headingsRailProvider],
      SCAN,
    );
    expect(snapshot.items.map((item) => item.label)).toEqual([
      "First",
      "Head",
      "Sub",
    ]);
    expect(buildRailSnapshot([headingsRailProvider], { items: [] })).toEqual({
      items: [],
      activeItemId: null,
    });
  });

  it("resolves the active item from the reading anchor and bottom", () => {
    const items = buildRailSnapshot([headingsRailProvider], SCAN).items;
    const context = {
      anchorLine: 0,
      visibleFrom: 1,
      visibleTo: 20,
      atBottom: false,
    };
    expect(resolveActiveRailItem(items, context)).toBeNull();
    expect(resolveActiveRailItem(items, { ...context, anchorLine: 1 })).toBe(
      "heading:1",
    );
    expect(resolveActiveRailItem(items, { ...context, anchorLine: 2 })).toBe(
      "heading:2",
    );
    expect(resolveActiveRailItem(items, { ...context, anchorLine: 10 })).toBe(
      "heading:4",
    );
    expect(
      resolveActiveRailItem(items, {
        ...context,
        anchorLine: 1,
        atBottom: true,
      }),
    ).toBe("heading:4");
  });
});

describe("rail controller", () => {
  it("scans initially, coalesces document updates, notifies subscribers and activates items", async () => {
    vi.useFakeTimers();
    try {
      const scan = vi.fn(
        (text: string): DocumentItemScan =>
          text.includes("changed")
            ? {
                items: [
                  { kind: "heading", label: "Changed", depth: 1, line: 1 },
                  { kind: "heading", label: "End", depth: 2, line: 4 },
                ],
              }
            : SCAN,
      );
      const config: RailConfig = {
        providers: [headingsRailProvider],
        scanDocumentItems: scan,
        debounceMs: 300,
      };
      const view = new EditorView({
        state: EditorState.create({
          doc: "# First\n## Head\n\n### Sub\n",
          extensions: [railExtension(config)],
        }),
      });
      const controller = railControllerFor(view);
      expect(controller).toBeDefined();
      expect(scan).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(0);
      expect(scan).toHaveBeenCalledTimes(1);
      expect(controller!.getSnapshot().items).toHaveLength(3);
      expect(controller!.getSnapshot().activeItemId).toBe("heading:1");
      const originalItems = controller!.getSnapshot().items;
      const listener = vi.fn();
      const unsubscribe = controller!.subscribe(listener);

      view.dispatch({ changes: { from: 0, insert: "changed\n" } });
      view.dispatch({ changes: { from: 0, insert: "changed\n" } });
      expect(listener).not.toHaveBeenCalled();
      vi.advanceTimersByTime(300);
      expect(scan).toHaveBeenCalledTimes(2);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(controller!.getSnapshot().items[0].label).toBe("Changed");
      expect(controller!.getSnapshot().activeItemId).toBe("heading:1");

      controller!.activate(originalItems[2]);
      expect(controller!.getSnapshot().activeItemId).toBe("heading:4");
      expect(view.state.selection.main.head).toBe(
        view.state.doc.line(4).from,
      );
      controller!.updateActive();
      expect(controller!.getSnapshot().activeItemId).toBe("heading:4");

      unsubscribe();
      view.destroy();
      await Promise.resolve();
      expect(railControllerFor(view)).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the same controller and rescans across view.setState", async () => {
    const view = new EditorView({
      state: EditorState.create({
        doc: "",
        extensions: [
          railExtension({
            providers: [headingsRailProvider],
            scanDocumentItems: (text) => ({
              items: text
                ? [{ kind: "heading", label: text.trim(), depth: 1, line: 1 }]
                : [],
            }),
          }),
        ],
      }),
    });
    const controller = railControllerFor(view);
    expect(controller!.getSnapshot()).toEqual({
      items: [],
      activeItemId: null,
    });
    view.setState(
      EditorState.create({
        doc: "# After swap\n",
        extensions: [
          railExtension({
            providers: [],
            scanDocumentItems: () => ({ items: [] }),
          }),
        ],
      }),
    );
    expect(railControllerFor(view)).toBe(controller);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(controller!.getSnapshot().items[0].label).toBe("# After swap");
    expect(controller!.getSnapshot().activeItemId).toBe("heading:1");
    view.destroy();
  });

  it("degrades to an empty snapshot when the scanner throws", async () => {
    const view = new EditorView({
      state: EditorState.create({
        doc: "# Head\n",
        extensions: [
          railExtension({
            providers: [headingsRailProvider],
            scanDocumentItems: () => {
              throw new Error("wasm unavailable");
            },
          }),
        ],
      }),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(railControllerFor(view)!.getSnapshot()).toEqual({
      items: [],
      activeItemId: null,
    });
    view.destroy();
  });
});

describe("canonical recognizer document-item adapter", () => {
  it("maps wl_document_items JSON and falls back to an empty scan", () => {
    const encoder = new TextEncoder();
    const bytes = encoder.encode(JSON.stringify({ items: SCAN.items }));
    const memory = new WebAssembly.Memory({ initial: 1 });
    const ptr = 8;
    const fake = {
      fm_alloc: () => ptr,
      fm_ptr: () => ptr,
      fm_len: () => bytes.length,
      wl_alloc_selector: () => 0,
      wl_resolve: () => 0,
      wl_outline: () => 0,
      wl_document_items: () => 0,
      wl_heading_link: () => 0,
      wl_link_lookup: () => 0,
      wl_compare_candidates: () => 0,
      memory,
    };
    const recognizer = createSubpathRecognizer(fake);
    expect(recognizer.scanDocumentItems("# Head\n")).toEqual({ items: [] });
    fake.wl_document_items = () => {
      new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
      return bytes.length;
    };
    expect(recognizer.scanDocumentItems("# Head\n")).toEqual({
      items: SCAN.items,
    });
  });
});
