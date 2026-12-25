// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { LensSnapshot } from "@workspace/editor/lens";
import { mountEditorLensView, type EditorLensApi } from "./EditorLens.native";

class FakeLens implements EditorLensApi {
  attached = false;
  attachCalls = 0;
  detachCalls = 0;
  resetCalls = 0;
  flushCalls = 0;
  replayStarts = 0;
  replayStops = 0;
  flags: string[] = ["watch-me"];
  viewValue: unknown = { kind: "fake-view" };
  replay = {
    start: () => {
      this.replayStarts += 1;
    },
    stop: () => {
      this.replayStops += 1;
    },
  };
  view(): unknown | null {
    return this.attached ? this.viewValue : null;
  }
  snapshot(): LensSnapshot {
    return {
      attached: this.attached,
      totals: {
        frames: 1,
        updates: 2,
        measureUpdates: 3,
        transactions: 0,
        docChanges: 4,
        constructs: 5,
        toDom: 6,
        domUpdates: 0,
        destroys: 7,
        eqHits: 8,
        eqMisses: 9,
      },
      frames: [],
      widgetEvents: [],
      measures: { "block-controller": 0, "embed-media": 0, capabilities: 0 },
      specSummary: [],
      rebuild: {
        builds: 10,
        nodesVisited: 11,
        docBytesVisited: 12,
        ranges: 13,
        widgetRanges: 14,
        domReuse: 0.5,
        eqHitRate: null,
      },
      phaseSpans: [
        { phase: "measure", label: "measure", frame: 3, ms: 0, count: 2 },
      ],
      internals: null,
      flags: this.flags,
    };
  }
  docView() {
    return {
      nodes: [
        {
          kind: "widget",
          from: 1,
          to: 5,
          tag: "div",
          className: "block-card extra",
          widget: "card",
          children: [],
        },
      ],
      truncated: true,
    };
  }
  isAttached(): boolean {
    return this.attached;
  }
  attach(): void {
    this.attached = true;
    this.attachCalls += 1;
  }
  detach(): void {
    this.attached = false;
    this.detachCalls += 1;
  }
  reset(): void {
    this.resetCalls += 1;
  }
  flush(): void {
    this.flushCalls += 1;
  }
  overlayRects() {
    return [
      {
        kind: "widget",
        from: 1,
        to: 5,
        left: 4,
        top: 6,
        width: 20,
        height: 12,
      },
    ];
  }
  formatReport(view?: unknown): string {
    return `report:${String(view)}`;
  }
}

function buttonByLabel(root: ParentNode, label: string): HTMLButtonElement {
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(
    (item) => item.textContent?.trim() === label,
  );
  if (!button) throw new Error(`missing button ${label}`);
  return button;
}

describe("native EditorLens panel", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("polls, attaches/detaches, measures, reports, resets, and handles vault reset", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const lens = new FakeLens();
    const handlers = new Map<string, Set<(payload: unknown) => void>>();
    const events = {
      on: (topic: string, listener: (payload: unknown) => void) => {
        let set = handlers.get(topic);
        if (!set) handlers.set(topic, (set = new Set()));
        set.add(listener);
        return () => set!.delete(listener);
      },
    };
    const written: Array<[string, string]> = [];
    const handle = mountEditorLensView(container, {
      lens,
      activeView: () => lens.viewValue,
      getEvents: () => events as never,
      writeReport: async (fileName, contents) => {
        written.push([fileName, contents]);
        return `out/${fileName}`;
      },
      pollMs: 1_000_000,
    });

    expect(container.textContent).toContain("EditorLens");
    expect(container.textContent).toContain("frames");
    expect(container.textContent).toContain("Rebuild signature");
    expect(container.textContent).toContain("2×");
    expect(container.textContent).toContain("watch-me");
    expect(container.textContent).toContain("rendered tiles (0)");

    buttonByLabel(container, "Attach").click();
    expect(lens.attached).toBe(true);
    expect(container.textContent).toContain("attached · lens: on");
    expect(lens.replayStarts).toBe(1);
    expect(container.querySelector("table tbody tr")?.textContent).toContain(
      "div.block-card",
    );
    expect(container.textContent).toContain("rendered tiles (1+)");
    buttonByLabel(container, "Measure").click();
    expect(lens.flushCalls).toBe(1);
    expect(container.textContent).toContain("1 tiles measured");
    expect(container.querySelectorAll("div[style*='width']").length).toBeGreaterThan(0);
    buttonByLabel(container, "Refresh layout").click();
    expect(lens.flushCalls).toBe(2);

    buttonByLabel(container, "Detach").click();
    expect(lens.attached).toBe(false);
    expect(container.textContent).toContain("detached · lens: off");
    expect(lens.replayStops).toBe(1);

    buttonByLabel(container, "Reset").click();
    expect(lens.resetCalls).toBe(1);
    expect(container.textContent).toContain("window reset");

    buttonByLabel(container, "Report").click();
    await Promise.resolve();
    await Promise.resolve();
    expect(written[0]?.[0]).toBe("editor-lens.md");
    expect(container.textContent).toContain("report: out/editor-lens.md");

    handlers.get("vault:reset")?.forEach((handler) => handler({}));
    expect(lens.attached).toBe(false);
    expect(lens.replayStops).toBe(2);
    expect(container.textContent).toContain("detached · lens: idle");
    expect(container.textContent).not.toContain("frames");
    expect(handlers.get("vault:reset")?.size ?? 0).toBe(1);

    handle.destroy();
    expect(container.children).toHaveLength(0);
    expect(handlers.get("vault:reset")?.size ?? 0).toBe(0);
  });
});
