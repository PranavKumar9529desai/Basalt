// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { SearchAppLike } from "../types";
import { createSearchController } from "../lib/searchController";
import { mountDockSearch } from "./DockSearch.native";

function makeFile(index: number) {
  return {
    path: `notes/file-${index}.md`,
    title: `file-${index}.md`,
    leafKind: "markdown" as const,
    score: 100 - index,
    matches: [
      {
        lineNumber: 3,
        text: `needle in file ${index}`,
        highlights: [{ start: 0, end: 6 }],
        contextBefore: [],
        contextAfter: [],
      },
    ],
  };
}

describe("native DockSearch", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("renders virtualized rows, opens matches, handles context actions, and disposes cleanly", async () => {
    const search = createSearchController();
    const opened: Array<[string, number | undefined]> = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const events = new Map<string, Set<(payload: unknown) => void>>();
    const app = {
      events: {
        on: (topic: string, listener: (payload: unknown) => void) => {
          let set = events.get(topic);
          if (!set) events.set(topic, (set = new Set()));
          set.add(listener);
          return () => set!.delete(listener);
        },
      },
      search,
    } as unknown as SearchAppLike;

    search.setState({
      dockSearchQuery: "needle",
      dockSearchResults: Array.from({ length: 80 }, (_, i) => makeFile(i)),
      dockSearchTotalHits: 80,
    });
    const handle = mountDockSearch(container, {
      onOpenNote: (path, line) => opened.push([path, line]),
      app,
    });

    const rows = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        "[data-dock-row-action='true']",
      ),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(100);
    const firstMatch = rows.find((button) =>
      (button.textContent ?? "").includes("needle in file 0"),
    );
    expect(firstMatch).toBeDefined();
    firstMatch!.click();
    expect(opened).toEqual([["notes/file-0.md", 3]]);

    const header = container.querySelector<HTMLElement>("[data-dock-row='file-header']");
    header!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        clientX: 20,
        clientY: 30,
      }),
    );
    const menu = document.querySelector<HTMLElement>(
      "[data-slot='context-menu-content']",
    );
    expect(menu?.textContent).toContain("Copy path");
    const copyItem = Array.from(menu?.children ?? []).find((item) =>
      item.textContent?.includes("Copy path"),
    ) as HTMLElement | undefined;
    copyItem?.click();

    const sortTrigger = container.querySelector<HTMLButtonElement>(
      "button[aria-label='Change sort order']",
    );
    sortTrigger!.click();
    const sortMenu = document.querySelector<HTMLElement>(
      "[role='menu'][aria-label='Sort search results']",
    );
    const sortItem = Array.from(sortMenu?.children ?? []).find((item) =>
      item.textContent?.includes("File name (Z to A)"),
    ) as HTMLElement | undefined;
    sortItem?.click();
    expect(search.getState().dockSortOrder).toBe("name-desc");

    search.setState({ dockShowMoreContext: true });
    expect(container.querySelectorAll("[data-dock-row-key]").length).toBeGreaterThan(0);

    events.get("vault:reset")?.forEach((handler) => handler({}));
    expect(container.querySelectorAll("[data-dock-row-key]").length).toBeGreaterThan(0);

    handle.destroy();
    expect(container.children).toHaveLength(0);
    expect(events.get("vault:reset")?.size ?? 0).toBe(0);
  });
});
