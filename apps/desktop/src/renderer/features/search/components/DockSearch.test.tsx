import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";

import { createSearchController } from "../lib/searchController";
const useSearchStore = createSearchController();
const testApp: SearchAppLike = {
  events: { on: () => () => {} },
  search: useSearchStore,
};
import type { FileMatch, SearchAppLike } from "../types";
import { DockSearch } from "./DockSearch";

const { hostCall } = vi.hoisted(() => ({
  hostCall: vi.fn<(endpoint: string, args?: unknown) => Promise<unknown>>(
    async () => [],
  ),
}));

// The shared stub fires synchronously on observe, which re-enters the
// virtualizer's measure loop when collapsing re-keys rows. Fire async.
class AsyncResizeObserverStub {
  constructor(private cb: ResizeObserverCallback) {}
  observe(el: Element) {
    const entry = {
      target: el,
      contentRect: el.getBoundingClientRect(),
      borderBoxSize: [],
      contentBoxSize: [],
      devicePixelContentBoxSize: [],
    } as unknown as ResizeObserverEntry;
    queueMicrotask(() =>
      this.cb([entry], this as unknown as ResizeObserver),
    );
  }
  unobserve() {}
  disconnect() {}
}

// @tanstack/react-virtual measures the scroll element via offsetHeight /
// offsetWidth, which are 0 in jsdom. Force a viewport so rows render.
beforeAll(() => {
  globalThis.ResizeObserver =
    AsyncResizeObserverStub as unknown as typeof ResizeObserver;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 300,
  });
});

function file(index: number, duplicateLine = false): FileMatch {
  const matches = Array.from({ length: 5 }, (_, line) => ({
    lineNumber: line + 1,
    text: `file ${index} match ${line + 1}`,
    highlights: [],
    contextBefore: [],
    contextAfter: [],
  }));
  if (duplicateLine) {
    matches.push({
      lineNumber: 1,
      text: "file 0 duplicate of line 1",
      highlights: [],
      contextBefore: [],
      contextAfter: [],
    });
  }
  return {
    path: `notes/file-${index}.md`,
    title: `file-${index}.md`,
    leafKind: "markdown",
    score: 100 - index,
    matches,
  };
}

describe("DockSearch virtualized results", () => {
  beforeEach(() => {
    vi.mocked(hostCall).mockReset();
    vi.mocked(hostCall).mockResolvedValue([]);
    installViewServices({
      directTransport: {
        send: async (endpoint: string, args?: unknown) => ({
          ok: true,
          value: await hostCall(endpoint, args),
        }),
      },
    } as unknown as ViewServices);
    act(() => {
      useSearchStore.setState({
        dockSearchQuery: "",
        dockSearchResults: [],
        dockSearchTotalHits: 0,
        isDockSearchLoading: false,
        dockSearchError: null,
        dockSortOrder: "relevance",
        dockCollapseAll: false,
        dockShowMoreContext: false,
      });
    });
  });

  it("bounds 100 files x 5 matches to viewport rows in the DOM", () => {
    const results = Array.from({ length: 100 }, (_, index) => file(index));
    act(() => {
      useSearchStore.setState({
        dockSearchResults: results,
        dockSearchTotalHits: 100,
      });
    });

    render(<DockSearch onOpenNote={vi.fn()} app={testApp} />);

    const rowButtons = screen.getAllByRole("button").filter((button) =>
      (button.textContent ?? "").includes("match") ||
      button.getAttribute("aria-label") === "Collapse file matches",
    );
    expect(rowButtons.length).toBeLessThan(60);
    expect(screen.getByText("file-0.md")).toBeTruthy();
    expect(screen.getByText("file 0 match 1")).toBeTruthy();
  });

  it("collapses a file's matches from its chevron and expands them again", () => {
    act(() => {
      useSearchStore.setState({
        dockSearchResults: [file(0), file(1)],
        dockSearchTotalHits: 2,
      });
    });

    render(<DockSearch onOpenNote={vi.fn()} app={testApp} />);

    expect(screen.getByText("file 0 match 1")).toBeTruthy();
    fireEvent.click(
      screen.getAllByRole("button", { name: "Collapse file matches" })[0] as HTMLElement,
    );

    expect(screen.queryByText("file 0 match 1")).toBeNull();
    expect(screen.getByText("file 1 match 1")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Expand file matches" }),
    );
    expect(screen.getByText("file 0 match 1")).toBeTruthy();
  });

  it("renders the deduped match count when a line repeats", () => {
    act(() => {
      useSearchStore.setState({
        dockSearchQuery: "zzz",
        dockSearchResults: [file(0, true)],
        dockSearchTotalHits: 1,
      });
    });

    render(<DockSearch onOpenNote={vi.fn()} app={testApp} />);

    expect(screen.getByText(/1 note \(5 matches\)/)).toBeTruthy();
    expect(screen.getByText("file 0 match 1")).toBeTruthy();
    expect(screen.queryByText("file 0 duplicate of line 1")).toBeNull();
  });

  it("re-runs the dock query on a typed vault batch without retyping", async () => {
    const handlers = new Map<string, Set<(payload: never) => void>>();
    const app: SearchAppLike = {
      events: {
        on: (topic: string, listener: (payload: never) => void) => {
          let set = handlers.get(topic);
          if (!set) handlers.set(topic, (set = new Set()));
          set.add(listener);
          return () => {
            set.delete(listener);
          };
        },
      } as unknown as SearchAppLike["events"],
    };
    vi.mocked(hostCall).mockResolvedValue({
      files: [file(0)],
      totalHits: 1,
    });
    act(() => {
      useSearchStore.setState({ dockSearchQuery: "needle" });
    });

    render(<DockSearch onOpenNote={vi.fn()} app={{ ...app, search: useSearchStore }} />);
    expect(vi.mocked(hostCall)).not.toHaveBeenCalled();

    act(() => {
      for (const handler of handlers.get("vault:structure-changed") ?? []) {
        handler({
          generation: 1,
          truncated: false,
          needsTreeRefresh: true,
          paths: new Set(["notes/file-0.md"]),
        } as never);
      }
    });

    await waitFor(() =>
      expect(screen.getByText("file 0 match 1")).toBeInTheDocument(),
    );
    expect(vi.mocked(hostCall)).toHaveBeenCalledWith("search_content", {
      query: "needle",
      limit: 100,
      options: {},
      channel: "dock",
    });
  });

  it("opens a match at its line when clicked", () => {
    const onOpenNote = vi.fn();
    act(() => {
      useSearchStore.setState({
        dockSearchResults: [file(0)],
        dockSearchTotalHits: 1,
      });
    });

    render(<DockSearch onOpenNote={onOpenNote} app={testApp} />);
    fireEvent.click(screen.getByRole("button", { name: /file 0 match 3/ }));

    expect(onOpenNote).toHaveBeenCalledWith("notes/file-0.md", 3);
  });

  it("highlights exact match spans instead of fuzzy letters across the line", () => {
    act(() => {
      useSearchStore.setState({
        dockSearchQuery: "mainframe",
        dockSearchResults: [
          {
            path: "notes/ibm.md",
            title: "IBM",
            leafKind: "markdown",
            score: 100,
            matches: [
              {
                lineNumber: 13,
                text: "Important Sub-System In Mainframe",
                highlights: [{ start: 24, end: 33 }],
                contextBefore: [],
                contextAfter: [],
              },
            ],
          },
        ],
        dockSearchTotalHits: 1,
      });
    });

    render(<DockSearch onOpenNote={vi.fn()} app={testApp} />);
    const hit = screen.getByText("Mainframe");
    expect(hit.className).toContain("bg-[var(--sat-find-match)]");
    expect(screen.queryByText("Ln 13")).toBeNull();
  });
});
