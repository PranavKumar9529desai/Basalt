/**
 * Agent snapshot seam for bookmark rename editors: agent setValue + press
 * of the sr-only submit commits the trimmed title for both a bookmark item
 * and a group, Escape cancels, and blur still commits for humans.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { useBookmarksStore } from "../store";
import type { BookmarkItem } from "../types";
import { BookmarkItemRow } from "./BookmarkItemRow";
import { BookmarkTree } from "./BookmarkTree";

vi.mock("../lib/persistence", () => ({
  loadBookmarksFromBackend: vi.fn().mockResolvedValue([]),
  saveBookmarksToBackend: vi.fn().mockResolvedValue(undefined),
}));

const agent = createAgent();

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

async function openRename(title: string) {
  fireEvent.contextMenu(screen.getByText(title));
  fireEvent.click(await screen.findByText("Rename"));
}

function expectChromeLess(el: HTMLElement) {
  const tokens = el.className.split(/\s+/);
  // A zero-width border wins over any adapter border color/width token.
  const zeroBorder = tokens.some(
    (token) => token === "border-0" || token === "border-none",
  );
  const invalid = el.getAttribute("aria-invalid") !== null;
  const chrome = tokens.filter((token) => {
    if (token === "border") return !zeroBorder;
    if (
      token.startsWith("border-") &&
      token !== "border-0" &&
      token !== "border-none"
    ) {
      return !zeroBorder;
    }
    if (token.includes("ring-") && !token.endsWith("ring-0")) {
      // aria-invalid ring tokens never paint on a valid rename input.
      return !(token.startsWith("aria-invalid:") && !invalid);
    }
    if (token.startsWith("shadow-") && token !== "shadow-none") return true;
    if (token.startsWith("bg-") && token !== "bg-transparent") return true;
    return false;
  });
  expect(chrome).toEqual([]);
}

describe("BookmarkRename agent snapshot", () => {
  beforeEach(() => {
    useBookmarksStore.setState({
      items: [fileItem, groupItem],
      collapsedGroups: {},
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders chrome-less bookmark rename inputs (no border, ring or fill)", async () => {
    const { unmount } = render(
      <BookmarkItemRow item={fileItem} onOpen={vi.fn()} />,
    );
    await openRename("Old bookmark");
    expectChromeLess(screen.getByLabelText('Rename bookmark "Old bookmark"'));
    unmount();

    render(
      <BookmarkTree
        items={[groupItem]}
        onOpen={vi.fn()}
        collisionKeys={new Set()}
      />,
    );
    await openRename("Work group");
    expectChromeLess(screen.getByLabelText('Rename group "Work group"'));
  });

  it("commits a bookmark rename via agent setValue + press", async () => {
    render(<BookmarkItemRow item={fileItem} onOpen={vi.fn()} />);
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
      expect(useBookmarksStore.getState().items[0]?.title).toBe("New bookmark");
    });
  });

  it("commits a group rename via agent setValue + press", async () => {
    render(
      <BookmarkTree
        items={[groupItem]}
        onOpen={vi.fn()}
        collisionKeys={new Set()}
      />,
    );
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
      expect(useBookmarksStore.getState().items[1]?.title).toBe("Projects");
    });
  });

  it("Escape cancels a bookmark rename without committing", async () => {
    render(<BookmarkItemRow item={fileItem} onOpen={vi.fn()} />);
    await openRename("Old bookmark");

    const input = screen.getByLabelText<HTMLInputElement>(
      'Rename bookmark "Old bookmark"',
    );
    fireEvent.change(input, { target: { value: "Changed" } });
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);

    expect(useBookmarksStore.getState().items[0]?.title).toBe("Old bookmark");
    expect(screen.queryByLabelText('Rename bookmark "Old bookmark"')).toBe(
      null,
    );
  });

  it("blur commits a bookmark rename for humans", async () => {
    render(<BookmarkItemRow item={fileItem} onOpen={vi.fn()} />);
    await openRename("Old bookmark");

    const input = screen.getByLabelText<HTMLInputElement>(
      'Rename bookmark "Old bookmark"',
    );
    fireEvent.change(input, { target: { value: "Blurred name" } });
    fireEvent.blur(input);

    await vi.waitFor(() => {
      expect(useBookmarksStore.getState().items[0]?.title).toBe("Blurred name");
    });
  });
});
