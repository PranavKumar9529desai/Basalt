import { act, renderHook } from "@testing-library/react";
import { DocumentAuthority, type FileChangeBatch } from "@workspace/app-api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingViewContextValue } from "../lib/drawingViewContext";
import { fingerprintDrawingPayload, useDrawingState } from "./useDrawingState";

const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => undefined);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

interface DiskDrawing {
  data_json: string;
  raw_markdown: string;
}

function sceneJson(element: Record<string, unknown>): string {
  return JSON.stringify({
    type: "excalidraw",
    version: 2,
    source: "basalt",
    elements: [element],
    appState: { viewBackgroundColor: "transparent", gridSize: 20 },
    files: {},
  });
}

const TAB = { id: "tab-drawing", path: "diagram.excalidraw.md", title: "diagram" };

let handler: ((batch: FileChangeBatch) => void) | null = null;
let viewContext: DrawingViewContextValue;
let disk: DiskDrawing;
let saveCalls: Array<{ data_json: string; raw_markdown: string | null }>;

function batchFor(path: string): FileChangeBatch {
  return {
    paths: new Set([path]),
    changes: [{ path, kind: "modified", needsTreeRefresh: false }],
    needsTreeRefresh: false,
  };
}

async function flushMicrotasks() {
  await act(async () => {
    for (let i = 0; i < 16; i++) await Promise.resolve();
  });
}

async function fireExternal(path: string) {
  const h = handler;
  if (!h) throw new Error("onFileChanged handler was not registered");
  await act(async () => {
    h(batchFor(path));
  });
  await flushMicrotasks();
}

beforeEach(() => {
  vi.useFakeTimers();
  handler = null;
  disk = {
    data_json: sceneJson({ id: "e1", version: 1, versionNonce: 1, isDeleted: false }),
    raw_markdown: "# hybrid",
  };
  saveCalls = [];
  viewContext = {
    documentAuthority: new DocumentAuthority(),
    endpoints: { queries: mockQueries() },
    showNotice: vi.fn(),
    onFileChanged: (h: (batch: FileChangeBatch) => void) => {
      handler = h;
      return () => {
        handler = null;
      };
    },
  } as unknown as DrawingViewContextValue;
  hostCall.mockReset();
  hostCall.mockImplementation(async (endpoint, args) => {
    if (endpoint === "read_drawing" || endpoint === "read_drawing_with_rev") {
      const payload = {
        data_json: disk.data_json,
        raw_markdown: disk.raw_markdown,
        text_elements: [],
        created: null,
        updated: null,
      };
      return endpoint === "read_drawing_with_rev" ? { payload, rev: "r1" } : payload;
    }
    if (endpoint === "save_drawing") {
      const call = args as { data_json: string; raw_markdown: string | null };
      saveCalls.push(call);
      if (call.data_json) disk = { ...disk, data_json: call.data_json };
      return "r2";
    }
    return undefined;
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useDrawingState external-change contract", () => {
  it("reloads a clean drawing on external edit and bumps the scene epoch", async () => {
    const { result } = renderHook(() => useDrawingState({ tab: TAB, viewContext }));
    await flushMicrotasks();
    expect(result.current.isLoaded).toBe(true);
    expect(result.current.initialData?.elements?.[0]?.id).toBe("e1");
    expect(result.current.sceneEpoch).toBe(0);

    disk = {
      ...disk,
      data_json: sceneJson({ id: "e2", version: 1, versionNonce: 9, isDeleted: false }),
    };
    await fireExternal(TAB.path);
    expect(result.current.initialData?.elements?.[0]?.id).toBe("e2");
    expect(result.current.sceneEpoch).toBe(1);
    expect(result.current.hasConflict).toBe(false);
    expect(saveCalls).toHaveLength(0);
  });

  it("dirty drawing + external edit surfaces conflict and blocks the save", async () => {
    const { result } = renderHook(() => useDrawingState({ tab: TAB, viewContext }));
    await flushMicrotasks();

    act(() => {
      result.current.onSceneChange(
        [
          {
            id: "e1",
            version: 2,
            versionNonce: 1,
            isDeleted: false,
          } as never,
        ],
        {},
        {},
      );
    });

    disk = {
      ...disk,
      data_json: sceneJson({ id: "e2", version: 1, versionNonce: 9, isDeleted: false }),
    };
    await fireExternal(TAB.path);
    expect(result.current.hasConflict).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await flushMicrotasks();
    expect(saveCalls).toHaveLength(0);

    await act(async () => {
      await result.current.resolveConflictKeepMine();
    });
    expect(saveCalls).toHaveLength(1);
    expect(JSON.parse(saveCalls[0].data_json).elements[0].version).toBe(2);
    expect(result.current.hasConflict).toBe(false);
  });

  it("fingerprintDrawingPayload ignores deleted stubs and view-state fields", () => {
    const a = fingerprintDrawingPayload({
      dataJson: JSON.stringify({
        elements: [
          { id: "e1", version: 1, isDeleted: false },
          { id: "gone", version: 3, isDeleted: true },
        ],
        appState: { gridSize: 20, viewBackgroundColor: "red", scrollX: 10 },
        files: {},
      }),
      rawMarkdown: null,
    });
    const b = fingerprintDrawingPayload({
      dataJson: JSON.stringify({
        elements: [{ id: "e1", version: 1, isDeleted: false }],
        appState: { gridSize: 20, scrollX: 999 },
        files: {},
      }),
      rawMarkdown: "ignored in canvas domain",
    });
    expect(a).toBe(b);
    expect(
      fingerprintDrawingPayload({ dataJson: "", rawMarkdown: "# notes" }),
    ).toBe("raw:# notes");
  });
});
