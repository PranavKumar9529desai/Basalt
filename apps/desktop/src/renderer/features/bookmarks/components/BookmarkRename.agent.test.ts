/**
 * Agent snapshot seam for bookmark rename editors: agent setValue + press
 * of the sr-only submit commits the trimmed title for both a bookmark item
 * and a group, Escape cancels, and blur still commits for humans.
 */
import { fireEvent, screen } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { expectChromeLess } from "../../../test/test-utils";
import {
  createBookmarkService,
  type BookmarkService,
} from "../lib/bookmarkService";
import { createBookmarksCollapsedStore } from "../lib/collapsedStore";
import * as persistence from "../lib/persistence";
import type { BookmarkItem } from "../types";
import {
  mountBookmarkItemRow,
  type BookmarkRowHandle,
} from "./BookmarkItemRow.native";
import { createSharedBookmarkContextMenu } from "./BookmarkRowContextMenu";
import {
  mountBookmarkTree,
  type BookmarkTreeHandle,
} from "./BookmarkTree.native";

vi.mock("../lib/persistence", () => ({
  loadBookmarksFromBackend: vi.fn().mockResolvedValue([]),
  saveBookmarksToBackend: vi.fn().mockResolvedValue(undefined),
}));

const agent = createAgent();

const cleanups: Array<() => void> = [];
let service: BookmarkService;
const collapsed = createBookmarksCollapsedStore(() => []);

function renderItem(item: BookmarkItem = fileItem): BookmarkRowHandle {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const contextMenu = createSharedBookmarkContextMenu();
  const handle = mountBookmarkItemRow(container, {
    item,
    onOpen: vi.fn(),
    service,
    contextMenu,
  });
  cleanups.push(() => {
    handle.destroy();
    contextMenu.destroy();
    container.remove();
  });
  return handle;
}

function renderTree(items: BookmarkItem[] = [groupItem]): BookmarkTreeHandle {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const handle = mountBookmarkTree(container, {
    items,
    onOpen: vi.fn(),
    collisionKeys: new Set(),
    service,
    collapsed,
  });
  cleanups.push(() => {
    handle.destroy();
    container.remove();
  });
  return handle;
}

const fileItem: BookmarkItem = {
  id: "b1",
  type: "file",
  path: "notes/a.md",
  title: "Old bookmark",
  ctime: 1,
};

const groupItem: BookmarkItem = {
  id: "g1",
  type: "group",
  title: "Work group",
  ctime: 1,
  items: [],
};

function savedTitles(): string[] {
  const calls = vi.mocked(persistence.saveBookmarksToBackend).mock.calls;
  const items = calls.at(-1)?.[0] ?? [];
  const titles: string[] = [];
  const visit = (nodes: BookmarkItem[]) => {
    for (const node of nodes) {
      if (node.title) titles.push(node.title);
      if (node.type === "group") visit(node.items);
    }
  };
  visit(items);
  return titles;
}

async function openRename(title: string) {
  fireEvent.contextMenu(screen.getByText(title));
  fireEvent.click(await screen.findByText("Rename"));
}

/**
 * The shared Input adapter emits a focus-ring color token; a
 * `focus-visible:ring-0` override makes it inert, so strip that inert token
 * before the generic chrome-less check (ring width 0 means no ring).
 */
function expectRenameChromeLess(el: HTMLElement) {
  if (!el.className.split(/\s+/).includes("focus-visible:ring-0")) {
    expectChromeLess(el);
    return;
  }
  const clone = el.cloneNode() as HTMLElement;
  clone.className = el.className
    .split(/\s+/)
    .filter(
      (token) =>
        !(
          token.startsWith("focus-visible:ring-[") &&
          !token.endsWith("ring-0")
        ),
    )
    .join(" ");
  expectChromeLess(clone);
}

describe("BookmarkRename agent snapshot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      fileItem,
      groupItem,
    ]);
    vi.mocked(persistence.saveBookmarksToBackend).mockResolvedValue(undefined);
    service?.dispose();
    service = createBookmarkService({
      getVaultPath: () => null,
      getTransport: () => ({ send: vi.fn() }) as never,
    });
  });

  afterEach(() => {
    for (const run of cleanups.splice(0)) run();
    document.body.replaceChildren();
    service.dispose();
  });

  it("renders chrome-less bookmark rename inputs (no border, ring or fill)", async () => {
    const row = renderItem();
    await openRename("Old bookmark");
    expectRenameChromeLess(screen.getByLabelText('Rename bookmark "Old bookmark"'));
    row.destroy();

    renderTree();
    await openRename("Work group");
    expectRenameChromeLess(screen.getByLabelText('Rename group "Work group"'));
  });

  it("commits a bookmark rename via agent setValue + press", async () => {
    renderItem();
    await openRename("Old bookmark");

    const input = agent
      .snapshot()
      .find((item) => item.label === 'Rename bookmark "Old bookmark"');
    expect(input).toBeTruthy();
    const submit = agent
      .snapshot()
      .find(
        (item) =>
          item.label === 'Confirm rename of bookmark "Old bookmark"' &&
          !item.offPage,
      );
    expect(submit).toBeTruthy();
    expect(submit!.actions).toContain("press");

    const set = await agent.act({
      steps: [
        { ref: input!.ref, action: "setValue", args: ["  New bookmark  "] },
      ],
    });
    expect(set.ok).toBe(true);
    const pressed = await agent.act({
      steps: [{ ref: submit!.ref, action: "press" }],
    });
    expect(pressed.ok).toBe(true);

    await vi.waitFor(() => {
      expect(savedTitles()).toContain("New bookmark");
    });
  });

  it("commits a group rename via agent setValue + press", async () => {
    renderTree();
    await openRename("Work group");

    const input = agent
      .snapshot()
      .find((item) => item.label === 'Rename group "Work group"');
    expect(input).toBeTruthy();
    const submit = agent
      .snapshot()
      .find(
        (item) =>
          item.label === 'Confirm rename of group "Work group"' &&
          !item.offPage,
      );
    expect(submit).toBeTruthy();

    await agent.act({
      steps: [{ ref: input!.ref, action: "setValue", args: ["  Projects  "] }],
    });
    const pressed = await agent.act({
      steps: [{ ref: submit!.ref, action: "press" }],
    });
    expect(pressed.ok).toBe(true);

    await vi.waitFor(() => {
      expect(savedTitles()).toContain("Projects");
    });
  });

  it("Escape cancels a bookmark rename without committing", async () => {
    renderItem();
    await openRename("Old bookmark");

    const input = screen.getByLabelText<HTMLInputElement>(
      'Rename bookmark "Old bookmark"',
    );
    fireEvent.change(input, { target: { value: "Changed" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);

    expect(persistence.saveBookmarksToBackend).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Rename bookmark "Old bookmark"')).toBe(
      null,
    );
  });

  it("blur commits a bookmark rename for humans", async () => {
    renderItem();
    await openRename("Old bookmark");

    const input = screen.getByLabelText<HTMLInputElement>(
      'Rename bookmark "Old bookmark"',
    );
    fireEvent.change(input, { target: { value: "Blurred name" } });
    fireEvent.blur(input);

    await vi.waitFor(() => {
      expect(savedTitles()).toContain("Blurred name");
    });
  });
});
