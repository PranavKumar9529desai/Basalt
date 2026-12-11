import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DockBookmarks } from "./DockBookmarks";
import { useBookmarksStore } from "../store";
import type { BookmarkGroupItem, BookmarkItem } from "../types";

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

function renderPanel(items: BookmarkItem[]) {
  useBookmarksStore.setState({
    items,
    collapsedGroups: {},
    loadBookmarks: vi.fn().mockResolvedValue(undefined),
  });
  render(
    <DockBookmarks
      onOpenNote={vi.fn()}
      onOpenSearch={vi.fn()}
      onRevealFolder={vi.fn()}
    />,
  );
}

function headerCount(): HTMLElement {
  return screen.getByTestId("bookmarks-total-count");
}

describe("<DockBookmarks />", () => {
  beforeEach(() => {
    useBookmarksStore.setState({ items: [], collapsedGroups: {} });
  });

  it("counts every descendant bookmark in the header and group rows", () => {
    const nested = group("nested", "Nested", [
      file("f2", "notes/b.md"),
      file("f3", "notes/c.md"),
    ]);
    const work = group("work", "Work", [file("f1", "notes/a.md"), nested]);

    renderPanel([work, file("f4", "root.md")]);

    expect(headerCount()).toHaveTextContent("4");
    expect(screen.getByRole("button", { name: "Work 3" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Nested 2" }),
    ).toBeInTheDocument();
  });

  it("shows the full folder path only for items whose titles collide", () => {
    renderPanel([
      file("c1", "projects/notes/meeting.md", "Meeting"),
      group("archive-group", "Archive", [
        file("c2", "archive/notes/meeting.md", "Meeting"),
      ]),
      file("c3", "misc/solo.md", "Solo"),
    ]);

    expect(screen.getAllByText("Meeting")).toHaveLength(2);
    expect(screen.getAllByText("· projects/notes")).toHaveLength(1);
    expect(screen.getAllByText("· archive/notes")).toHaveLength(1);
    expect(screen.queryByText("· notes")).not.toBeInTheDocument();
    expect(screen.queryByText("· misc")).not.toBeInTheDocument();
  });

  it("renders group counts as pills matching the other dock panels", () => {
    renderPanel([group("work", "Work", [file("f1", "notes/a.md")])]);
    const row = screen.getByRole("button", { name: "Work 1" });
    const pill = [...row.querySelectorAll("span")].find(
      (el) => el.textContent === "1",
    );
    expect(pill?.className).toContain("rounded-full");
    expect(pill?.className).toContain("bg-[var(--sat-surface-3)]");
    expect(pill?.className).toContain("px-1.5");
    expect(pill?.className).toContain("sat-type-micro");
    expect(pill?.className).toContain("tabular-nums");
  });

  it("renders heading and search type context after the title", () => {
    renderPanel([
      heading("h1", "notes/project.md", "Plan", "Launch plan"),
      heading("h2", "notes/project.md", "Risks"),
      search("s1", "design system", "Design search"),
      search("s2", "roadmap"),
    ]);

    expect(
      screen.getByRole("button", { name: /Launch plan/ }),
    ).toHaveTextContent("Launch plan · project § Plan");
    expect(screen.getByRole("button", { name: /§ Risks/ })).toHaveTextContent(
      "project · § Risks",
    );
    expect(
      screen.getByRole("button", { name: /Design search/ }),
    ).toHaveTextContent("Design search · “design system”");
    expect(
      screen.getByRole("button", { name: /^roadmap$/ }),
    ).toBeInTheDocument();
  });

  it("renders ungrouped items without a fake section header", () => {
    renderPanel([file("f1", "notes/a.md", "Solo")]);

    expect(headerCount()).toHaveTextContent("1");
    expect(screen.getByRole("button", { name: /Solo/ })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Toggle group/ }),
    ).not.toBeInTheDocument();
  });
});
