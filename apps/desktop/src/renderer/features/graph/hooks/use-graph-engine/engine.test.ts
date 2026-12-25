// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { graphBenchHandle } from "../../lib/benchState";
import { GraphSessionService } from "../../lib/graphSessionService";
import { createGraphEngine } from "./engine";

vi.mock("./scene", () => ({
  initScene: () => ({ destroy: vi.fn() }),
  restoreRendererResources: () => false,
}));

vi.mock("./draw", () => ({
  startDrawLoop: () => ({ destroy: vi.fn() }),
}));

vi.mock("./bindEvents", () => ({
  bindInteractions: () => ({ destroy: vi.fn() }),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("createGraphEngine", () => {
  it("opens and releases native graph session on dispose and guards bench handle ownership", async () => {
    const open = vi.fn(async () => new Uint8Array(0));
    const step = vi.fn(async () => new Uint8Array(0));
    const close = vi.fn(async () => true);
    const graphSessions = new GraphSessionService({ open, step, close });

    const makeOptions = (leafId: string) => ({
      glCanvas: document.createElement("canvas"),
      labelCanvas: document.createElement("canvas"),
      wrapEl: document.createElement("div"),
      controls: {
        current: {
          query: "",
          local: false,
          showOrphans: true,
          showTags: false,
          showFolders: false,
          showAttach: false,
          activeNotePath: null,
          localDepth: 1,
          localRoot: null,
        },
      },
      openNoteRef: { current: vi.fn() },
      setQuery: vi.fn(),
      vaultPath: "/vault",
      leafId,
      graphSessions,
    });

    const first = createGraphEngine(makeOptions("graph-1"));
    expect(first.start()).toBe(true);
    const firstHandle = graphBenchHandle();
    expect(firstHandle).not.toBeNull();
    expect(graphSessions.activeSessionCount).toBe(1);
    const firstSessionId = graphSessions.getSessionId("graph-1")!;

    const second = createGraphEngine(makeOptions("graph-2"));
    expect(second.start()).toBe(true);
    const secondHandle = graphBenchHandle();
    expect(secondHandle).not.toBe(firstHandle);
    expect(graphSessions.activeSessionCount).toBe(2);

    // Disposing the first engine closes its session without wiping the second leaf's bench handle.
    first.dispose();
    expect(close).toHaveBeenCalledWith(firstSessionId);
    expect(graphSessions.activeSessionCount).toBe(1);
    expect(graphBenchHandle()).toBe(secondHandle);

    // Visibility changes propagate cleanly without throwing.
    second.setVisible(false);
    second.setVisible(true);

    second.dispose();
    expect(graphSessions.activeSessionCount).toBe(0);
    expect(graphBenchHandle()).toBeNull();
  });
});
