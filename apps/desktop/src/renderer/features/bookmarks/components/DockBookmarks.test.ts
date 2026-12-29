import { fireEvent, screen, waitFor } from "@testing-library/dom";
function act<T>(fn: () => T): T {
  return fn();
}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  mountDockBookmarks,
  type DockBookmarksHandle,
  type DockBookmarksProps,
} from "./DockBookmarks.native";
import { createBookmarksPresentation, type BookmarksPresentation } from "../runtime";
import * as persistence from "../lib/persistence";
import type { BookmarkGroupItem, BookmarkItem, BookmarksAppLike } from "../types";

vi.mock("../lib/persistence", () => ({
  loadBookmarksFromBackend: vi.fn(),
  saveBookmarksToBackend: vi.fn(),
}));

function file(id: string, path: string, title?: string): BookmarkItem {
  return { id, type: "file", path, title, ctime: 1 };
}

function heading(
  id: string,
  path: string,
  subpath: string,
  title?: string,
): BookmarkItem {
  return { id, type: "heading", path, subpath, title, ctime: 1 };
}

function search(id: string, query: string, title?: string): BookmarkItem {
  return { id, type: "search", query, title, ctime: 1 };
}

function group(
  id: string,
  title: string,
  items: BookmarkItem[],
): BookmarkGroupItem {
  return { id, type: "group", title, ctime: 1, items };
}

let bookmarks: BookmarksPresentation;

function installVault(vaultPath: string) {
  bookmarks?.dispose();
  bookmarks = createBookmarksPresentation({
    getVaultPath: () => vaultPath,
    getTransport: () => ({ send: vi.fn() }) as never,
  });
}

const mounted: Array<{ container: HTMLDivElement; handle: DockBookmarksHandle }> =
  [];

function renderPanel(
  items: BookmarkItem[],
  app?: BookmarksAppLike,
  extra?: Partial<Pick<DockBookmarksProps, "hasPath" | "activePath" | "views">>,
) {
  vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue(items);
  bookmarks.reset();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const props: DockBookmarksProps = {
    bookmarks,
    onOpenNote: vi.fn(),
    onOpenSearch: vi.fn(),
    onRevealFolder: vi.fn(),
    app,
    ...extra,
  };
  const handle = mountDockBookmarks(container, props);
  mounted.push({ container, handle });
  return { handle, props, container };
}

function fakeApp() {
  const handlers = new Map<string, ((payload: unknown) => void)[]>();
  const app: BookmarksAppLike = {
    events: {
      on(topic: string, listener: (payload: unknown) => void) {
        const list = handlers.get(topic) ?? [];
        list.push(listener);
        handlers.set(topic, list);
        return () => {
          handlers.set(
            topic,
            (handlers.get(topic) ?? []).filter((item) => item !== listener),
          );
        };
      },
    } as BookmarksAppLike["events"],
  };
  const emit = (topic: string, payload: unknown = {}) => {
    for (const listener of handlers.get(topic) ?? []) listener(payload);
  };
  return { app, emit };
}

describe("<DockBookmarks />", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([]);
    vi.mocked(persistence.saveBookmarksToBackend).mockResolvedValue(undefined);
    installVault("/vault-a");
  });

  afterEach(() => {
    for (const { container, handle } of mounted.splice(0)) {
      handle.destroy();
      container.remove();
    }
    bookmarks?.dispose();
  });

  it("pulls bookmarks on mount and renders nested groups without counts", async () => {
    const nested = group("nested", "Nested", [
      file("f2", "notes/b.md"),
      file("f3", "notes/c.md"),
    ]);
    const work = group("work", "Work", [file("f1", "notes/a.md"), nested]);

    renderPanel([work, file("f4", "root.md")]);

    const workButton = await screen.findByRole("button", { name: "Work" });
    expect(workButton).toHaveTextContent(/^Work$/);
    expect(screen.getByRole("button", { name: "Nested" })).toHaveTextContent(
      /^Nested$/,
    );
    expect(screen.queryByTestId("bookmarks-total-count")).not.toBeInTheDocument();
    expect(screen.queryByText("4 bookmarks")).not.toBeInTheDocument();
  });

  it("uses the registered view glyph for non-markdown file bookmarks", async () => {
    const views = {
      viewTypeForPath: vi.fn((path: string) =>
        path.endsWith(".canvas")
          ? "canvas"
          : path.endsWith(".kanban.md")
            ? "kanban"
            : "markdown",
      ),
      get: vi.fn((type: string) => ({
        glyph: type === "kanban" ? "kanban" : "layout-dashboard",
      })),
    } as unknown as NonNullable<DockBookmarksProps["views"]>;
    const { handle, props } = renderPanel(
      [
        file("c1", "boards/plan.canvas"),
        file("k1", "boards/tasks.kanban.md"),
      ],
      undefined,
      { views },
    );

    const canvasButton = await screen.findByRole("button", { name: "plan" });
    const kanbanButton = screen.getByRole("button", { name: "tasks" });
    expect(views.viewTypeForPath).toHaveBeenCalledWith("boards/plan.canvas");
    expect(views.get).toHaveBeenCalledWith("canvas");
    expect(views.get).toHaveBeenCalledWith("kanban");
    expect(canvasButton.querySelector("svg")).toBeInTheDocument();
    expect(kanbanButton.querySelector("svg")).toBeInTheDocument();

    const originalIcon = canvasButton.querySelector("svg")!.innerHTML;
    const nextViews = {
      viewTypeForPath: vi.fn(() => "canvas"),
      get: vi.fn(() => ({ glyph: "file-text" })),
    } as unknown as NonNullable<DockBookmarksProps["views"]>;
    handle.update({ ...props, views: nextViews });
    expect(nextViews.viewTypeForPath).toHaveBeenCalledWith("boards/plan.canvas");
    expect(
      screen.getByRole("button", { name: "plan" }).querySelector("svg")?.innerHTML,
    ).not.toBe(originalIcon);
  });

  it("shows the full folder path only for items whose titles collide", async () => {
    renderPanel([
      file("c1", "projects/notes/meeting.md", "Meeting"),
      group("archive-group", "Archive", [
        file("c2", "archive/notes/meeting.md", "Meeting"),
      ]),
      file("c3", "misc/solo.md", "Solo"),
    ]);

    expect(await screen.findAllByText("Meeting")).toHaveLength(2);
    expect(screen.getAllByText("· projects/notes")).toHaveLength(1);
    expect(screen.getAllByText("· archive/notes")).toHaveLength(1);
    expect(screen.queryByText("· notes")).not.toBeInTheDocument();
    expect(screen.queryByText("· misc")).not.toBeInTheDocument();
  });

  it("renders heading and search type context after the title", async () => {
    renderPanel([
      heading("h1", "notes/project.md", "Plan", "Launch plan"),
      heading("h2", "notes/project.md", "Risks"),
      search("s1", "design system", "Design search"),
      search("s2", "roadmap"),
    ]);

    expect(
      await screen.findByRole("button", { name: /^Launch plan/ }),
    ).toHaveTextContent("Launch plan · project § Plan");
    expect(screen.getByRole("button", { name: /^project.*§ Risks/ })).toHaveTextContent(
      "project · § Risks",
    );
    expect(
      screen.getByRole("button", { name: /^Design search/ }),
    ).toHaveTextContent("Design search · “design system”");
    expect(screen.getByRole("button", { name: /^roadmap$/ })).toBeInTheDocument();
  });

  it("renders ungrouped items without a fake section header or dead collapse-all button", async () => {
    renderPanel([file("f1", "notes/a.md", "Solo")]);

    expect(await screen.findByRole("button", { name: "Solo" })).toBeInTheDocument();
    expect(screen.queryByTestId("bookmarks-total-count")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Toggle group/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Collapse all groups/ }),
    ).not.toBeInTheDocument();
  });

  it("clears displayed items and repulls on vault:reset", async () => {
    const { app, emit } = fakeApp();
    renderPanel([file("old", "old-vault.md", "Old vault note")], app);
    expect(
      await screen.findByRole("button", { name: "Old vault note" }),
    ).toBeInTheDocument();

    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("new", "new-vault.md", "New vault note"),
    ]);
    act(() => emit("vault:reset"));

    expect(
      await screen.findByRole("button", { name: "New vault note" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Old vault note")).not.toBeInTheDocument();
  });

  it("repulls on bookmarks:changed", async () => {
    const { app, emit } = fakeApp();
    renderPanel([file("f1", "notes/a.md", "First")], app);
    expect(
      await screen.findByRole("button", { name: "First" }),
    ).toBeInTheDocument();

    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("f1", "notes/a.md", "First"),
      file("f2", "notes/b.md", "Second"),
    ]);
    act(() => emit("bookmarks:changed"));

    expect(
      await screen.findByRole("button", { name: "Second" }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("bookmarks-total-count")).not.toBeInTheDocument();
  });

  it("clears the previous vault items when the vault runtime switches", async () => {
    const { handle: previous } = renderPanel([file("old", "old-vault.md", "Old vault note")]);
    expect(
      await screen.findByRole("button", { name: "Old vault note" }),
    ).toBeInTheDocument();

    previous.destroy();
    act(() => installVault("/vault-b"));
    renderPanel([file("new", "new-vault.md", "New vault note")]);

    expect(
      await screen.findByRole("button", { name: "New vault note" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Old vault note")).not.toBeInTheDocument();
  });

  it("opens file and heading bookmarks with subpath on click", async () => {
    const { props } = renderPanel([
      file("f1", "notes/a.md", "Alpha"),
      heading("h1", "notes/project.md", "#Plan", "Launch plan"),
    ]);

    fireEvent.click(await screen.findByRole("button", { name: "Alpha" }));
    expect(props.onOpenNote).toHaveBeenCalledWith("notes/a.md", {
      mode: undefined,
    });

    fireEvent.click(
      screen.getByRole("button", { name: /^Launch plan/ }),
    );
    expect(props.onOpenNote).toHaveBeenCalledWith("notes/project.md", {
      mode: undefined,
      subpath: "#Plan",
    });
  });

  it("deletes groups and removes bookmarks via inline hover actions", async () => {
    renderPanel([
      group("g1", "New Group", []),
      file("f1", "notes/a.md", "Alpha"),
    ]);

    fireEvent.click(
      await screen.findByRole("button", { name: 'Delete group "New Group"' }),
    );
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "New Group" }),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: "Alpha" }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: 'Remove bookmark "Alpha"' }),
    );
    expect(await screen.findByText("No bookmarks")).toBeInTheDocument();
  });

  it("keeps the collapse-all toolbar button synced with manual group collapse", async () => {
    renderPanel([group("g1", "Work", [file("f1", "notes/a.md")])]);

    const toggle = await screen.findByRole("button", {
      name: 'Toggle group "Work"',
    });
    expect(
      screen.getByRole("button", { name: "Collapse all groups" }),
    ).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(
      await screen.findByRole("button", { name: "Expand all groups" }),
    ).toBeInTheDocument();
  });

  it("reconciles rows by key with one shared context menu per tree", async () => {
    const { handle, props } = renderPanel([
      group("g1", "Work", [file("f1", "notes/a.md", "Alpha")]),
      file("f2", "notes/b.md", "Beta"),
    ]);

    const betaBtnBefore = await screen.findByRole("button", { name: "Beta" });
    expect(document.querySelectorAll('[data-slot="menu-trigger"]')).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: 'Toggle group "Work"' }));
    expect(screen.getByRole("button", { name: "Beta" })).toBe(betaBtnBefore);

    handle.update({ ...props, activePath: "notes/a.md" });
    expect(screen.getByRole("button", { name: "Beta" })).toBe(betaBtnBefore);
    expect(document.querySelectorAll('[data-slot="menu-trigger"]')).toHaveLength(1);
  });

  it("shows a live broken-path indicator and clears it when the file reappears", async () => {
    const { app, emit } = fakeApp();
    let exists = false;
    renderPanel([file("f1", "notes/gone.md", "Gone")], app, {
      hasPath: () => exists,
    });

    expect(
      await screen.findByTestId("bookmark-missing-indicator"),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("bookmark-missing-indicator").closest("[data-missing]"),
    ).toHaveAttribute("data-missing", "true");
    expect(
      screen.getByRole("button", { name: /Gone.*File not found in vault/ }),
    ).toBeInTheDocument();
    const indicator = screen.getByTestId("bookmark-missing-indicator");
    expect(indicator).toHaveAttribute("role", "img");
    expect(indicator).toHaveAttribute("aria-label", "File not found in vault");

    exists = true;
    act(() => emit("vault:structure-changed"));
    expect(
      screen.queryByTestId("bookmark-missing-indicator"),
    ).not.toBeInTheDocument();
  });

  function mockRowRect(el: HTMLElement, top: number, height = 28): void {
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
      top,
      bottom: top + height,
      left: 0,
      right: 200,
      width: 200,
      height,
      x: 0,
      y: top,
      toJSON: () => ({}),
    });
  }

  function mockDropBounds(container: HTMLDivElement): void {
    const tree = container.querySelector<HTMLElement>(
      '[data-bookmark-tree="true"]',
    )!;
    const panel = tree.parentElement!;
    const rect = (bottom: number): DOMRect => ({
      top: 0,
      bottom,
      left: 0,
      right: 200,
      width: 200,
      height: bottom,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(tree, "getBoundingClientRect").mockReturnValue(rect(300));
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(rect(400));
  }

  it("shows the left pill on an empty group target and moves the bookmark into it", async () => {
    const { container } = renderPanel([
      file("f1", "notes/a.md", "Alpha"),
      group("g1", "New Group", []),
    ]);

    const alphaRow = (await screen.findByRole("button", { name: "Alpha" })).closest(
      "[data-bookmark-id]",
    ) as HTMLElement;
    const groupRow = screen
      .getByRole("button", { name: "New Group" })
      .closest("[data-bookmark-id]") as HTMLElement;

    mockDropBounds(container);
    mockRowRect(alphaRow, 0);
    mockRowRect(groupRow, 28);

    fireEvent.pointerDown(alphaRow, { pointerId: 1, button: 0, clientX: 20, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 20, clientY: 42 });
    expect(groupRow).toHaveAttribute("data-drop-inside", "true");
    expect(alphaRow.style.opacity).toBe("0.45");
    expect(screen.queryByTestId("bookmark-drag-ghost")).not.toBeInTheDocument();
    const pill = screen.getByTestId("bookmark-drop-indicator");
    expect(pill.style.left).toBe("4px");
    expect(pill.style.top).toBe("34px");
    expect(pill.style.height).toBe("16px");
    expect(pill).toHaveClass("rounded-full", "bg-[var(--sat-accent-primary)]");
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 20, clientY: 42 });
    expect(screen.queryByTestId("bookmark-drop-indicator")).not.toBeInTheDocument();
    expect(alphaRow.style.opacity).toBe("");

    await waitFor(() => {
      const saved =
        vi.mocked(persistence.saveBookmarksToBackend).mock.calls.at(-1)?.[0] ?? [];
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({
        type: "group",
        title: "New Group",
        items: [expect.objectContaining({ title: "Alpha" })],
      });
    });
  });

  it("places the left pill on a row target and in the root gutter for root-end drops", async () => {
    const { container } = renderPanel([
      group("g1", "Work", [file("f1", "notes/a.md", "Alpha")]),
      file("f2", "notes/b.md", "Beta"),
    ]);

    const groupRow = (await screen.findByRole("button", { name: "Work" })).closest(
      "[data-bookmark-id]",
    ) as HTMLElement;
    const alphaRow = screen
      .getByRole("button", { name: "Alpha" })
      .closest("[data-bookmark-id]") as HTMLElement;
    const betaRow = screen
      .getByRole("button", { name: "Beta" })
      .closest("[data-bookmark-id]") as HTMLElement;

    mockDropBounds(container);
    mockRowRect(groupRow, 0);
    mockRowRect(alphaRow, 28);
    mockRowRect(betaRow, 56);

    fireEvent.pointerDown(alphaRow, { pointerId: 1, button: 0, clientX: 20, clientY: 40 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 20, clientY: 65 });
    expect(screen.queryByTestId("bookmark-drag-ghost")).not.toBeInTheDocument();
    let pill = screen.getByTestId("bookmark-drop-indicator");
    expect(pill.style.left).toBe("4px");
    expect(pill.style.top).toBe("62px");
    expect(pill.style.height).toBe("16px");
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 20, clientY: 100 });
    pill = screen.getByTestId("bookmark-drop-indicator");
    expect(pill.style.left).toBe("4px");
    expect(pill.style.top).toBe("86px");
    expect(pill.style.height).toBe("16px");
    expect(pill).toHaveClass("z-[70]");
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 20, clientY: 100 });
    expect(screen.queryByTestId("bookmark-drop-indicator")).not.toBeInTheDocument();

    await waitFor(() => {
      const saved = vi.mocked(persistence.saveBookmarksToBackend).mock.calls.at(-1)?.[0] ?? [];
      expect(saved).toHaveLength(3);
      expect(saved[0]).toMatchObject({ type: "group", title: "Work", items: [] });
      expect(saved[1]).toMatchObject({ type: "file", title: "Beta" });
      expect(saved[2]).toMatchObject({ type: "file", title: "Alpha" });
    });
  });

  it("ignores drag targets outside the bookmark panel", async () => {
    const { container } = renderPanel([
      group("g1", "Work", []),
      file("f1", "notes/a.md", "Alpha"),
    ]);

    const groupRow = (await screen.findByRole("button", { name: "Work" })).closest(
      "[data-bookmark-id]",
    ) as HTMLElement;
    const alphaRow = screen
      .getByRole("button", { name: "Alpha" })
      .closest("[data-bookmark-id]") as HTMLElement;
    mockDropBounds(container);
    mockRowRect(groupRow, 0);
    mockRowRect(alphaRow, 28);

    fireEvent.pointerDown(alphaRow, {
      pointerId: 1,
      button: 0,
      clientX: 20,
      clientY: 40,
    });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 20, clientY: 14 });
    expect(groupRow).toHaveAttribute("data-drop-inside", "true");
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 500, clientY: 14 });
    expect(groupRow).not.toHaveAttribute("data-drop-inside");
    expect(
      screen.queryByTestId("bookmark-drop-indicator"),
    ).not.toBeInTheDocument();
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 20, clientY: 14 });
    expect(groupRow).toHaveAttribute("data-drop-inside", "true");
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 20, clientY: 500 });
    expect(
      screen.queryByTestId("bookmark-drop-indicator"),
    ).not.toBeInTheDocument();
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 20, clientY: 500 });
    expect(vi.mocked(persistence.saveBookmarksToBackend)).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Alpha" })).toBeInTheDocument();
  });

  it("reorders bookmarks from the keyboard and context menu", async () => {
    renderPanel([
      file("f1", "notes/a.md", "Alpha"),
      file("f2", "notes/b.md", "Beta"),
    ]);
    const alpha = await screen.findByRole("button", { name: "Alpha" });
    alpha.focus();
    fireEvent.keyDown(alpha, { key: "ArrowDown", altKey: true });
    await waitFor(() => {
      const saved =
        vi.mocked(persistence.saveBookmarksToBackend).mock.calls.at(-1)?.[0] ?? [];
      expect(
        saved.map((item) => (item.type === "file" ? item.title : "")),
      ).toEqual(["Beta", "Alpha"]);
    });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Alpha" }),
    );

    fireEvent.contextMenu(screen.getByText("Alpha"), {
      clientX: 10,
      clientY: 10,
    });
    expect(await screen.findByText("Move up")).toBeInTheDocument();
    expect(screen.queryByText("Move down")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Move up"));
    await waitFor(() => {
      const saved =
        vi.mocked(persistence.saveBookmarksToBackend).mock.calls.at(-1)?.[0] ?? [];
      expect(
        saved.map((item) => (item.type === "file" ? item.title : "")),
      ).toEqual(["Alpha", "Beta"]);
    });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Alpha" }),
    );
  });

  function mockWrapLayout() {
    return vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const id = this.dataset.bookmarkWrapId;
        if (!id) {
          return {
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            width: 0,
            height: 0,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          };
        }
        const wraps = Array.from(
          document.querySelectorAll<HTMLElement>("[data-bookmark-wrap-id]"),
        );
        const top = Math.max(0, wraps.indexOf(this)) * 28;
        return {
          top,
          bottom: top + 28,
          left: 0,
          right: 200,
          width: 200,
          height: 28,
          x: 0,
          y: top,
          toJSON: () => ({}),
        };
      });
  }

  function captureAnimations() {
    const animations: Array<{
      element: Element;
      frames: Keyframe[];
      options: KeyframeAnimationOptions;
    }> = [];
    const original = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "animate",
    );
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      writable: true,
      value(
        this: Element,
        frames: Keyframe[],
        options: KeyframeAnimationOptions,
      ) {
        animations.push({ element: this, frames, options });
        return {
          finished: Promise.resolve(),
          cancel: vi.fn(),
          finish: vi.fn(),
        } as unknown as Animation;
      },
    });
    const restore = () => {
      if (original) Object.defineProperty(Element.prototype, "animate", original);
      else
        delete (Element.prototype as unknown as { animate?: unknown }).animate;
    };
    return { animations, restore };
  }

  it("animates bookmark wrappers when an item moves out of a group to the root", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
    }) as unknown as typeof window.matchMedia;
    const rectSpy = mockWrapLayout();
    const { animations, restore } = captureAnimations();
    try {
      renderPanel([
        group("g1", "Work", [file("f1", "notes/a.md", "Alpha")]),
        file("f2", "notes/b.md", "Beta"),
      ]);
      await screen.findByRole("button", { name: "Alpha" });
      expect(animations).toHaveLength(0);

      await act(async () => {
        await bookmarks.service.moveBookmark("f1", null, 2);
      });

      const byId = new Map(
        animations.map((entry) => [
          (entry.element as HTMLElement).dataset.bookmarkWrapId,
          entry,
        ]),
      );
      expect(byId.has("g1")).toBe(false);
      expect(byId.get("f1")?.frames).toEqual([
        expect.objectContaining({ translate: "0px -28px" }),
        { translate: "0px 0px" },
      ]);
      expect(byId.get("f2")?.frames).toEqual([
        expect.objectContaining({ translate: "0px 28px" }),
        { translate: "0px 0px" },
      ]);
      expect(byId.get("f1")?.options.duration).toBe(140);
    } finally {
      rectSpy.mockRestore();
      restore();
      window.matchMedia = originalMatchMedia;
    }
  });

  it("skips bookmark reflow animations when reduced motion is preferred", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
    }) as unknown as typeof window.matchMedia;
    const rectSpy = mockWrapLayout();
    const { animations, restore } = captureAnimations();
    try {
      renderPanel([
        group("g1", "Work", [file("f1", "notes/a.md", "Alpha")]),
        file("f2", "notes/b.md", "Beta"),
      ]);
      await screen.findByRole("button", { name: "Alpha" });

      await act(async () => {
        await bookmarks.service.moveBookmark("f1", null, 2);
      });

      expect(animations).toHaveLength(0);
    } finally {
      rectSpy.mockRestore();
      restore();
      window.matchMedia = originalMatchMedia;
    }
  });
});
