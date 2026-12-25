import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  AppHub,
  ViewMountContext,
  WorkspaceLeafHandle,
} from "@workspace/app-api";
import { DisposableStore } from "@workspace/utils/pure";
import {
  DocumentAuthority,
  ViewStateRegistry,
  installViewServices,
  type ViewServices,
} from "@workspace/views/contracts";
import type { KanbanBoard } from "../types";
import { KanbanView } from "./KanbanView";
import { createKanbanView } from "./kanbanNative";

const PATH_ONE = "boards/one.kanban.md";
const PATH_TWO = "boards/two.kanban.md";

function makeBoard(
  lanes: Array<{ title: string; cards?: string[] }>,
): KanbanBoard {
  return {
    frontmatter: "---\nkanban-plugin: board\n---\n",
    prelude: [],
    lanes: lanes.map(({ title, cards = [] }) => ({
      heading: `## ${title}\n`,
      title,
      wip_limit: null,
      should_mark_complete: false,
      collapsed: false,
      prelude: [],
      entries: cards.map((card) => ({
        prefix: "- [ ] ",
        check_char: " ",
        title_raw: card,
        block_id: null,
        metadata: { date: null, time: null, tags: [] },
        lines: [],
      })),
    })),
    archive: null,
    settings: null,
    trailing_raw: [],
    trailing_newline: true,
  };
}

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  cleanup();
  document.body.replaceChildren();
  installViewServices(null);
});

describe("KanbanView document switches", () => {
  it("mounts natively and resets fresh-lane UI state on a board switch", async () => {
    const boards: Record<string, KanbanBoard> = {
      [PATH_ONE]: makeBoard([{ title: "To Do", cards: ["First card"] }]),
      [PATH_TWO]: makeBoard([{ title: "Doing", cards: ["Second card"] }]),
    };
    const revs: Record<string, string> = { [PATH_ONE]: "r1", [PATH_TWO]: "r1" };
    const saves: unknown[] = [];
    const queries = {
      read_kanban_with_rev: vi.fn(async ({ path }: { path: string }) => ({
        ok: true,
        value: { board: boards[path] ?? null, rev: revs[path] ?? "r1" },
      })),
      save_kanban: vi.fn(async (args: { path: string }) => {
        saves.push(args);
        revs[args.path] = `${revs[args.path] ?? "r1"}-saved`;
        return { ok: true, value: revs[args.path] };
      }),
    };
    const authority = new DocumentAuthority();
    const registry = new ViewStateRegistry();
    cleanups.push(() => authority.dispose());
    installViewServices({
      endpoints: { queries },
      documentAuthority: authority,
      viewStates: registry,
      onFileChanged: () => () => undefined,
    } as unknown as ViewServices);

    const view = render(
      <KanbanView
        tab={{
          id: "tab-kanban",
          path: PATH_ONE,
          title: "one",
          viewType: "kanban",
        }}
        leafId="leaf-1"
      />,
    );
    expect(await screen.findByRole("button", { name: "First card" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "To Do" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /New lane/ }));
    const newLaneInput = await screen.findByLabelText("New lane title");
    fireEvent.change(newLaneInput, { target: { value: "Ideas" } });
    fireEvent.keyDown(newLaneInput, { key: "Enter" });

    expect(
      await screen.findByLabelText('Rename lane "Ideas"'),
    ).toBeTruthy();

    view.rerender(
      <KanbanView
        tab={{
          id: "tab-kanban",
          path: PATH_TWO,
          title: "two",
          docEpoch: 2,
          viewType: "kanban",
        }}
        leafId="leaf-1"
      />,
    );

    expect(
      await screen.findByRole("button", { name: "Second card" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Doing" })).toBeTruthy();
    expect(screen.queryByLabelText('Rename lane "Ideas"')).toBeNull();
  });
});

describe("native kanban BasaltView", () => {
  it("mounts via lifecycle, restores scroll, converts vault events, resolves conflicts and switches paths", async () => {
    const authority = new DocumentAuthority();
    const registry = new ViewStateRegistry();
    const leafDisposables = new DisposableStore();
    cleanups.push(() => {
      leafDisposables.dispose();
      registry.clear();
      authority.dispose();
    });

    const boards = new Map<string, KanbanBoard>([
      [PATH_ONE, makeBoard([{ title: "To Do", cards: ["Ship it"] }])],
      [PATH_TWO, makeBoard([{ title: "Doing", cards: ["Next card"] }])],
    ]);
    const revs = new Map<string, string>([
      [PATH_ONE, "r1"],
      [PATH_TWO, "r1"],
    ]);
    const saves: Array<{ path: string; force: boolean }> = [];
    const queries = {
      read_kanban_with_rev: vi.fn(async ({ path }: { path: string }) => ({
        ok: true,
        value: {
          board: boards.get(path) ?? null,
          rev: revs.get(path) ?? "r1",
        },
      })),
      save_kanban: vi.fn(
        async (args: { path: string; force: boolean }) => {
          saves.push(args);
          revs.set(args.path, "saved");
          return { ok: true, value: "saved" };
        },
      ),
    };

    const listeners = new Map<string, Set<(payload: unknown) => void>>();
    const events = {
      on(topic: string, handler: (payload: unknown) => void) {
        let set = listeners.get(topic);
        if (!set) {
          set = new Set();
          listeners.set(topic, set);
        }
        set.add(handler);
        return () => {
          set!.delete(handler);
        };
      },
      emit(topic: string, payload: unknown) {
        for (const handler of Array.from(listeners.get(topic) ?? [])) {
          handler(payload);
        }
      },
    };
    const vaultBatch = (path: string) => ({
      paths: new Set([path]),
      changes: [
        {
          path,
          oldPath: null,
          kind: "modified",
          mtime: null,
          tagsChanged: false,
          linksChanged: false,
          structural: false,
        },
      ],
      generation: 1,
      revision: 1,
      origin: "external",
      truncated: false,
      needsTreeRefresh: false,
      needsLinkRefresh: false,
    });

    const leafEl = document.createElement("div");
    document.body.appendChild(leafEl);
    const leaf = {
      id: "leaf-native-kanban",
      viewType: "kanban",
      state: {
        path: PATH_ONE,
        docEpoch: 1,
        viewState: { type: "kanban", boardScrollLeft: 123 },
      },
      contentEl: leafEl,
      pinned: false,
      getViewState: () => undefined,
      setViewState: () => undefined,
      setTitle: () => undefined,
      focus: () => leafEl.focus(),
      dispose: () => undefined,
    } as unknown as WorkspaceLeafHandle;
    const ctx: ViewMountContext = {
      app: {
        endpoints: { queries },
        documentAuthority: authority,
        viewStates: registry,
        events,
      } as unknown as AppHub,
      leaf,
      disposables: leafDisposables,
    };

    const view = createKanbanView();
    cleanups.push(() => view.dispose());
    view.mount(leafEl, ctx);

    await waitFor(() => {
      expect(leafEl.textContent).toContain("Ship it");
    });
    expect(
      leafEl.querySelector<HTMLElement>("[data-kanban-board]")?.scrollLeft,
    ).toBe(123);
    expect(view.getViewState?.()).toEqual({
      type: "kanban",
      boardScrollLeft: 123,
    });
    expect(registry.harvest("leaf-native-kanban")).toEqual({
      type: "kanban",
      boardScrollLeft: 123,
    });

    view.onHide?.();
    expect(
      leafEl
        .querySelector("[data-basalt-kanban-leaf]")
        ?.getAttribute("data-view-visible"),
    ).toBe("false");
    view.onShow?.();
    expect(
      leafEl
        .querySelector("[data-basalt-kanban-leaf]")
        ?.getAttribute("data-view-visible"),
    ).toBe("true");

    boards.set(PATH_ONE, makeBoard([{ title: "To Do", cards: ["External card"] }]));
    events.emit("vault:external-changed", vaultBatch(PATH_ONE));
    await waitFor(() => {
      expect(leafEl.textContent).toContain("External card");
    });

    fireEvent.click(
      screen.getByRole("checkbox", { name: 'Mark complete "External card"' }),
    );
    boards.set(PATH_ONE, makeBoard([{ title: "To Do", cards: ["Disk again"] }]));
    events.emit("vault:external-changed", vaultBatch(PATH_ONE));
    await waitFor(() => {
      expect(leafEl.textContent).toContain(
        "File changed externally. Keep your edits or reload from disk?",
      );
    });
    expect(saves).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
    await waitFor(() => {
      expect(saves).toHaveLength(1);
    });
    expect(saves[0]).toMatchObject({ path: PATH_ONE, force: true });
    await waitFor(() => {
      expect(leafEl.textContent).not.toContain("File changed externally");
    });

    view.updateState?.({
      path: PATH_TWO,
      docEpoch: 2,
      viewState: { type: "kanban", boardScrollLeft: 42 },
    });
    await waitFor(() => {
      expect(leafEl.textContent).toContain("Next card");
    });
    await waitFor(() => {
      expect(
        leafEl.querySelector<HTMLElement>("[data-kanban-board]")?.scrollLeft,
      ).toBe(42);
    });
    expect(view.getViewState?.()).toEqual({
      type: "kanban",
      boardScrollLeft: 42,
    });

    view.dispose();
    expect(leafEl.querySelector("[data-basalt-kanban-leaf]")).toBeNull();
    expect(registry.harvest("leaf-native-kanban")).toBeUndefined();
  });
});
