import { act, screen } from "@testing-library/react";
import { installViewServices, type ViewServices } from "@workspace/views";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  mountDockBookmarks,
  type DockBookmarksHandle,
  type DockBookmarksProps,
} from "./DockBookmarks.native";
import * as bookmarkService from "../lib/bookmarkService";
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

function installVault(vaultPath: string) {
  installViewServices({
    vaultPath,
    // Persistence is mocked here, but the service still resolves its
    // transport before calling it.
    directTransport: { send: vi.fn() } as never,
  } as unknown as ViewServices);
}

const mounted: Array<{ container: HTMLDivElement; handle: DockBookmarksHandle }> =
  [];

function renderPanel(items: BookmarkItem[], app?: BookmarksAppLike) {
  vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue(items);
  bookmarkService.resetBookmarks();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const props: DockBookmarksProps = {
    onOpenNote: vi.fn(),
    onOpenSearch: vi.fn(),
    onRevealFolder: vi.fn(),
    app,
  };
  const handle = mountDockBookmarks(container, props);
  mounted.push({ container, handle });
  return handle;
}

function fakeApp() {
  const handlers = new Map<string, ((payload: unknown) => void)[]>();
  const app: BookmarksAppLike = {
    events: {
      on(topic, listener) {
        const list = handlers.get(topic) ?? [];
        list.push(listener as (payload: unknown) => void);
        handlers.set(topic, list);
        return () => {
          handlers.set(
            topic,
            (handlers.get(topic) ?? []).filter((item) => item !== listener),
          );
        };
      },
    },
  };
  const emit = (topic: string, payload: unknown = {}) => {
    for (const listener of handlers.get(topic) ?? []) listener(payload);
  };
  return { app, emit };
}

function headerCount(): HTMLElement {
  return screen.getByTestId("bookmarks-total-count");
}

describe("<DockBookmarks />", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([]);
    vi.mocked(persistence.saveBookmarksToBackend).mockResolvedValue(undefined);
    installVault("/vault-a");
    bookmarkService.resetBookmarks();
  });

  afterEach(() => {
    for (const { container, handle } of mounted.splice(0)) {
      handle.destroy();
      container.remove();
    }
    installViewServices(null as unknown as ViewServices);
  });

  it("pulls bookmarks on mount and counts every descendant", async () => {
    const nested = group("nested", "Nested", [
      file("f2", "notes/b.md"),
      file("f3", "notes/c.md"),
    ]);
    const work = group("work", "Work", [file("f1", "notes/a.md"), nested]);

    renderPanel([work, file("f4", "root.md")]);

    expect(
      await screen.findByRole("button", { name: "Work 3" }),
    ).toBeInTheDocument();
    expect(headerCount()).toHaveTextContent("4");
    expect(
      screen.getByRole("button", { name: "Nested 2" }),
    ).toBeInTheDocument();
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
      await screen.findByRole("button", { name: /Launch plan/ }),
    ).toHaveTextContent("Launch plan · project § Plan");
    expect(screen.getByRole("button", { name: /§ Risks/ })).toHaveTextContent(
      "project · § Risks",
    );
    expect(
      screen.getByRole("button", { name: /Design search/ }),
    ).toHaveTextContent("Design search · “design system”");
    expect(screen.getByRole("button", { name: /^roadmap$/ })).toBeInTheDocument();
  });

  it("renders ungrouped items without a fake section header or dead collapse-all button", async () => {
    renderPanel([file("f1", "notes/a.md", "Solo")]);

    expect(await screen.findByRole("button", { name: /Solo/ })).toBeInTheDocument();
    expect(headerCount()).toHaveTextContent("1");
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
      await screen.findByRole("button", { name: /Old vault note/ }),
    ).toBeInTheDocument();

    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("new", "new-vault.md", "New vault note"),
    ]);
    act(() => emit("vault:reset"));

    expect(
      await screen.findByRole("button", { name: /New vault note/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Old vault note")).not.toBeInTheDocument();
  });

  it("repulls on bookmarks:changed", async () => {
    const { app, emit } = fakeApp();
    renderPanel([file("f1", "notes/a.md", "First")], app);
    expect(
      await screen.findByRole("button", { name: /First/ }),
    ).toBeInTheDocument();

    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("f1", "notes/a.md", "First"),
      file("f2", "notes/b.md", "Second"),
    ]);
    act(() => emit("bookmarks:changed"));

    expect(
      await screen.findByRole("button", { name: /Second/ }),
    ).toBeInTheDocument();
    expect(headerCount()).toHaveTextContent("2");
  });

  it("clears the previous vault items when vaultPath changes", async () => {
    renderPanel([file("old", "old-vault.md", "Old vault note")]);
    expect(
      await screen.findByRole("button", { name: /Old vault note/ }),
    ).toBeInTheDocument();

    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("new", "new-vault.md", "New vault note"),
    ]);
    act(() => installVault("/vault-b"));

    expect(
      await screen.findByRole("button", { name: /New vault note/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Old vault note")).not.toBeInTheDocument();
  });
});
