import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type FileChangeBatch, type ViewServices } from "@workspace/views";
import type { KanbanBoard } from "../types";
import { useKanbanBoard } from "./useKanbanBoard";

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

function makeBoard(title: string): KanbanBoard {
  return {
    frontmatter: "---\nkanban-plugin: board\n---\n",
    prelude: [],
    lanes: [
      {
        heading: "## To Do\n",
        title: "To Do",
        wip_limit: null,
        should_mark_complete: false,
        collapsed: false,
        prelude: [],
        entries: [
          {
            prefix: "- [ ] ",
            check_char: " ",
            title_raw: title,
            block_id: "abc1234",
            metadata: { date: null, time: null, tags: [] },
            lines: [],
          },
        ],
      },
    ],
    archive: null,
    settings: null,
    trailing_raw: [],
    trailing_newline: true,
  } as KanbanBoard;
}

const TAB = { id: "tab-kanban", path: "board.kanban", title: "board" };

let handler: ((batch: FileChangeBatch) => void) | null = null;
let diskBoard: KanbanBoard;
let diskRev: string;
let saveCalls: unknown[];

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

function firstCardTitle(board: KanbanBoard | null): string | undefined {
  const entry = board?.lanes[0]?.entries[0];
  return typeof entry === "object" ? entry.title_raw : undefined;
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
  diskBoard = makeBoard("External card");
  diskRev = "r1";
  saveCalls = [];
  installViewServices({
    endpoints: { queries: mockQueries() },
    markTabDirty: vi.fn(),
    showNotice: vi.fn(),
    onFileChanged: (h: (batch: FileChangeBatch) => void) => {
      handler = h;
      return () => {
        handler = null;
      };
    },
  } as unknown as ViewServices);
  hostCall.mockReset();
  hostCall.mockImplementation(async (endpoint, args) => {
    if (endpoint === "read_kanban") return diskBoard;
    if (endpoint === "read_kanban_with_rev") return { board: diskBoard, rev: diskRev };
    if (endpoint === "save_kanban") {
      saveCalls.push(args);
      diskRev = "r2";
      return diskRev;
    }
    return undefined;
  });
});

afterEach(() => {
  installViewServices(null);
  vi.useRealTimers();
});

describe("useKanbanBoard external-change contract", () => {
  it("reloads a clean board on external edit", async () => {
    diskBoard = makeBoard("Loaded card");
    const { result } = renderHook(() => useKanbanBoard({ tab: TAB }));
    await flushMicrotasks();
    expect(result.current.isLoaded).toBe(true);
    expect(firstCardTitle(result.current.board)).toBe("Loaded card");

    diskBoard = makeBoard("External card");
    await fireExternal(TAB.path);
    expect(firstCardTitle(result.current.board)).toBe("External card");
    expect(result.current.hasConflict).toBe(false);
    expect(saveCalls).toHaveLength(0);
  });

  it("dirty board + external edit surfaces conflict and blocks the save", async () => {
    diskBoard = makeBoard("Loaded card");
    const { result } = renderHook(() => useKanbanBoard({ tab: TAB }));
    await flushMicrotasks();

    diskBoard = makeBoard("External card");
    act(() => {
      result.current.applyMutation((b) => ({
        ...b,
        lanes: b.lanes.map((lane) => ({
          ...lane,
          entries: lane.entries.map((entry) =>
            typeof entry === "object" && entry.title_raw === "Loaded card"
              ? { ...entry, title_raw: "My edit" }
              : entry,
          ),
        })),
      }));
    });

    await fireExternal(TAB.path);
    expect(result.current.hasConflict).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await flushMicrotasks();
    expect(saveCalls).toHaveLength(0);
    // Local edits survive the conflict.
    expect(firstCardTitle(result.current.board)).toBe("My edit");

    await act(async () => {
      await result.current.resolveConflictKeepMine();
    });
    expect(saveCalls).toHaveLength(1);
    expect(result.current.hasConflict).toBe(false);
  });
});
