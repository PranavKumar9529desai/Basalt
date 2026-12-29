function act<T>(fn: () => T): T {
  return fn();
}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentAuthority, type FileChangeBatch } from "@workspace/app-api";
import type { KanbanBoard } from "../types";
import {
  KanbanDocumentController,
  vaultExternalChangeToFileBatch,
  type KanbanEndpointTables,
} from "./kanbanDocumentLease";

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
  };
}

const TAB = { path: "board.kanban" };

let diskBoard: KanbanBoard;
let diskRev: string;
let saveCalls: unknown[];
let readCalls: unknown[];

function batchFor(path: string): FileChangeBatch {
  return {
    paths: new Set([path]),
    changes: [{ path, kind: "modified", needsTreeRefresh: false }],
    needsTreeRefresh: false,
  };
}

async function flushMicrotasks() {
  await act(async () => {
    for (let i = 0; i < 16; i += 1) await Promise.resolve();
  });
}

function firstCardTitle(board: KanbanBoard | null): string | undefined {
  const entry = board?.lanes[0]?.entries[0];
  return typeof entry === "object" ? entry.title_raw : undefined;
}

function mockEndpoints(): KanbanEndpointTables {
  return {
    binaryBody: {
      read_kanban_with_rev: vi.fn(async (args: { path: string }) => {
        readCalls.push(args);
        return {
          ok: true,
          value: {
            metadata: { rev: diskRev },
            body: new TextEncoder().encode(JSON.stringify(diskBoard)),
          },
        };
      }),
    },
    bytes: {
      save_kanban: vi.fn(
        async (args: { path: string; expected_rev?: string | null; force?: boolean | null }, bytes: Uint8Array) => {
          saveCalls.push({
            ...args,
            board: JSON.parse(new TextDecoder().decode(bytes)),
          });
          diskRev = "r2";
          return { ok: true, value: diskRev };
        },
      ),
    },
  } as unknown as KanbanEndpointTables;
}

let authority: DocumentAuthority;
let controller: KanbanDocumentController | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  authority = new DocumentAuthority();
  diskBoard = makeBoard("External card");
  diskRev = "r1";
  saveCalls = [];
  readCalls = [];
  controller = new KanbanDocumentController({
    path: TAB.path,
    leafId: "leaf-kanban-test",
    endpoints: mockEndpoints(),
    authority,
  });
});

afterEach(() => {
  controller?.destroy();
  controller = null;
  authority.dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("KanbanDocumentController external-change contract", () => {
  it("reloads a clean board on external edit", async () => {
    diskBoard = makeBoard("Loaded card");
    await controller!.load();
    await flushMicrotasks();
    expect(controller!.isLoaded.get()).toBe(true);
    expect(firstCardTitle(controller!.board.get())).toBe("Loaded card");

    diskBoard = makeBoard("Reloaded card");
    authority.notifyExternal(batchFor(TAB.path));
    await flushMicrotasks();
    expect(firstCardTitle(controller!.board.get())).toBe("Reloaded card");
    expect(controller!.hasConflict.get()).toBe(false);
    expect(saveCalls).toHaveLength(0);
  });

  it("dirty board + external edit surfaces conflict and blocks the save", async () => {
    diskBoard = makeBoard("Loaded card");
    await controller!.load();
    await flushMicrotasks();

    diskBoard = makeBoard("External card");
    controller!.mutate((board) => ({
      ...board,
      lanes: board.lanes.map((lane) => ({
        ...lane,
        entries: lane.entries.map((entry) =>
          typeof entry === "object" && entry.title_raw === "Loaded card"
            ? { ...entry, title_raw: "My edit" }
            : entry,
        ),
      })),
    }));

    authority.notifyExternal(batchFor(TAB.path));
    expect(controller!.hasConflict.get()).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await flushMicrotasks();
    expect(saveCalls).toHaveLength(0);
    // Local edits survive the conflict.
    expect(firstCardTitle(controller!.board.get())).toBe("My edit");

    await act(async () => {
      await controller!.resolveConflictKeepMine();
    });
    expect(saveCalls).toHaveLength(1);
    expect(saveCalls[0]).toMatchObject({
      path: TAB.path,
      expected_rev: "r1",
      force: true,
    });
    expect(controller!.hasConflict.get()).toBe(false);
  });

  it("reloads disk bytes when resolving a conflict with reload", async () => {
    diskBoard = makeBoard("Loaded card");
    await controller!.load();
    await flushMicrotasks();
    controller!.mutate((board) => ({
      ...board,
      lanes: board.lanes.map((lane) => ({ ...lane, title: "Mine" })),
    }));
    diskBoard = makeBoard("Disk card");
    authority.notifyExternal(batchFor(TAB.path));
    expect(controller!.hasConflict.get()).toBe(true);

    await act(async () => {
      await controller!.resolveConflictReload();
    });
    await flushMicrotasks();
    expect(controller!.hasConflict.get()).toBe(false);
    expect(firstCardTitle(controller!.board.get())).toBe("Disk card");
    expect(saveCalls).toHaveLength(0);
  });

  it("converts vault external batches into FileChangeBatch entries", () => {
    const batch = vaultExternalChangeToFileBatch({
      paths: ["a.kanban", "b.kanban", "c.kanban"],
      changes: [
        {
          path: "a.kanban",
          kind: "removed",
          structural: true,
          oldPath: "old.kanban",
        },
        { path: "b.kanban", kind: "metadata", structural: false },
        { path: "c.kanban", kind: "created", structural: false },
      ],
      needsTreeRefresh: false,
      truncated: false,
    } as unknown as Parameters<typeof vaultExternalChangeToFileBatch>[0]);
    expect(batch.paths.has("a.kanban")).toBe(true);
    expect(batch.changes).toEqual([
      {
        path: "a.kanban",
        oldPath: "old.kanban",
        kind: "deleted",
        needsTreeRefresh: true,
      },
      {
        path: "b.kanban",
        oldPath: undefined,
        kind: "modified",
        needsTreeRefresh: false,
      },
      {
        path: "c.kanban",
        oldPath: undefined,
        kind: "created",
        needsTreeRefresh: false,
      },
    ]);
  });
});
