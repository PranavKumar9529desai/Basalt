import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { useSearchStore } from "../store";
import { QuickSwitcher } from "./QuickSwitcher";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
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
    suggestFiles: (args: {
      query: string;
      mode: "open" | "link";
      limit: number;
    }) =>
      hostCall("suggest", {
        query: args.query,
        mode: args.mode,
        limit: args.limit,
      }),
    queries: mockQueries(),
  };
});

// The shared ResizeObserver stub fires synchronously inside observe(),
// which re-enters the virtualizer when a row node is replaced while its
// cache entry is pending (the recents-merge transition on clear). A real
// ResizeObserver never fires synchronously, so guard re-entrant callbacks.
class GuardedResizeObserver {
  private firing = false;
  constructor(private cb: ResizeObserverCallback) {}
  observe(el: Element) {
    if (this.firing) return;
    this.firing = true;
    try {
      this.cb(
        [
          {
            target: el,
            contentRect: el.getBoundingClientRect(),
            borderBoxSize: [],
            contentBoxSize: [],
            devicePixelContentBoxSize: [],
          } as unknown as ResizeObserverEntry,
        ],
        this as unknown as ResizeObserver,
      );
    } finally {
      this.firing = false;
    }
  }
  unobserve() {}
  disconnect() {}
}

// @tanstack/react-virtual measures the scroll element via offsetHeight /
// offsetWidth, which are 0 in jsdom. Force a viewport so rows render.
beforeAll(() => {
  globalThis.ResizeObserver =
    GuardedResizeObserver as unknown as typeof ResizeObserver;
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 300,
  });
});

describe("QuickSwitcher create row", () => {
  beforeEach(() => {
    vi.mocked(hostCall).mockReset();
    useSearchStore.setState({
      isSwitcherOpen: false,
      switcherQuery: "",
      switcherResults: [],
      isSwitcherLoading: false,
      switcherError: null,
    });
  });

  it("renders the create row when the query matches no file", async () => {
    vi.mocked(hostCall).mockResolvedValue([]);
    act(() => {
      useSearchStore.getState().openSwitcher();
      useSearchStore.getState().setSwitcherQuery("beta");
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.getByText(/Create new note:/)).toBeInTheDocument();
  });

  it("Enter on the create row creates the note and closes on success", async () => {
    const onCreate = vi.fn().mockResolvedValue(true);
    const onOpen = vi.fn();
    vi.mocked(hostCall).mockResolvedValue([]);
    act(() => {
      useSearchStore.getState().openSwitcher();
      useSearchStore.getState().setSwitcherQuery("beta");
    });
    render(<QuickSwitcher onOpen={onOpen} onCreate={onCreate} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(onCreate).toHaveBeenCalledWith("beta");
    expect(onOpen).not.toHaveBeenCalled();
    expect(useSearchStore.getState().isSwitcherOpen).toBe(false);
  });

  it("shows an error and stays open when creation fails", async () => {
    const onCreate = vi.fn().mockResolvedValue(false);
    vi.mocked(hostCall).mockResolvedValue([]);
    act(() => {
      useSearchStore.getState().openSwitcher();
      useSearchStore.getState().setSwitcherQuery("beta");
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={onCreate} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(screen.getByText("Could not create note")).toBeInTheDocument();
    expect(useSearchStore.getState().isSwitcherOpen).toBe(true);
  });
  it("the × button dismisses the switcher when the query is empty", () => {
    vi.mocked(hostCall).mockResolvedValue([]);
    act(() => {
      useSearchStore.getState().openSwitcher();
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
    const close = screen.getByRole("button", { name: "Close" });
    act(() => {
      fireEvent.click(close);
    });
    expect(useSearchStore.getState().isSwitcherOpen).toBe(false);
  });

  it("the × button clears the query before dismissing", () => {
    vi.mocked(hostCall).mockResolvedValue([]);
    act(() => {
      useSearchStore.getState().openSwitcher();
      useSearchStore.getState().setSwitcherQuery("beta");
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
    const clear = screen.getByRole("button", { name: "Clear search" });
    act(() => {
      fireEvent.click(clear);
    });
    expect(useSearchStore.getState().switcherQuery).toBe("");
    expect(useSearchStore.getState().isSwitcherOpen).toBe(true);
  });

  it("renders exactly one circled close affordance", () => {
    vi.mocked(hostCall).mockResolvedValue([]);
    act(() => {
      useSearchStore.getState().openSwitcher();
      useSearchStore.getState().setSwitcherQuery("beta");
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
    const affordances = screen.getAllByRole("button", {
      name: /clear search|close/i,
    });
    expect(affordances).toHaveLength(1);
    expect(affordances[0]).toHaveAttribute("data-slot", "input-clear-button");
  });

  it("highlights result rows with the nucleo-provided indices", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(hostCall).mockResolvedValue([
        {
          path: "/vault/borrow-checker.md",
          title: "borrow-checker",
          score: 100,
          indices: [0, 1, 2, 3, 4, 5],
        },
      ]);
      act(() => {
        useSearchStore.getState().openSwitcher();
      });
      render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
      await act(async () => {
        fireEvent.change(screen.getByRole("combobox"), {
          target: { value: "borrow" },
        });
        vi.advanceTimersByTime(200);
      });
      const hit = screen.getByText("borrow");
      expect(hit).toBeInTheDocument();
      expect(hit.classList.contains("sat-match")).toBe(true);
      expect(hit.className).not.toContain("sat-accent-primary");
    } finally {
      vi.useRealTimers();
    }
  });

  it("calls onOpen with mode tab when Cmd+Enter is pressed on a result", async () => {
    const onOpen = vi.fn();
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        {
          path: "/vault/canvas.canvas",
          title: "canvas",
          score: 100,
          indices: [],
        },
      ],
    });
    render(<QuickSwitcher onOpen={onOpen} onCreate={vi.fn()} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter", metaKey: true });
    });
    expect(onOpen).toHaveBeenCalledWith("/vault/canvas.canvas", {
      mode: "tab",
    });
    expect(useSearchStore.getState().isSwitcherOpen).toBe(false);
  });

  it("prioritizes recentPaths when the query is empty", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        { path: "/vault/alpha.md", title: "alpha", score: 0, indices: [] },
        { path: "/vault/beta.md", title: "beta", score: 0, indices: [] },
      ],
    });
    render(
      <QuickSwitcher
        onOpen={vi.fn()}
        onCreate={vi.fn()}
        recentPaths={["/vault/beta.md"]}
      />,
    );
    const buttons = screen.getAllByRole("option");
    expect(buttons[0]).toHaveTextContent("beta");
    expect(screen.queryByText("Recent")).not.toBeInTheDocument();
    expect(screen.queryByText("All files")).not.toBeInTheDocument();
  });

  it("renders a path query as one left-to-right path string with no section labels", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        {
          path: "Fleeting/Maths/chapter 6.md",
          title: "chapter 6",
          score: 100,
          indices: [9, 10, 11, 12, 13],
          folder: "Fleeting/Maths",
          indicesBasis: "path",
        },
      ],
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.getByRole("option")).toHaveTextContent(
      "Fleeting/Maths/chapter 6",
    );
    expect(screen.queryByText("Recent")).not.toBeInTheDocument();
    expect(screen.queryByText("All files")).not.toBeInTheDocument();
  });

  it("omits the path for root notes and shows only the relative directory for nested notes", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        {
          path: "root-note.md",
          title: "root-note",
          score: 0,
          indices: [],
        },
        {
          path: "projects/nested-note.md",
          title: "nested-note",
          score: 0,
          indices: [],
        },
      ],
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.queryByText("Vault root")).not.toBeInTheDocument();
    expect(screen.getByText("projects/")).toBeInTheDocument();
  });

  it("renders a leaf icon for a .base row with its extension in the title, no badge for .md", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        {
          path: "Projects.base",
          title: "Projects.base",
          score: 0,
          indices: [],
        },
        { path: "Projects.md", title: "Projects", score: 0, indices: [] },
      ],
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
    const rows = screen.getAllByRole("option");
    expect(rows[0]).toHaveTextContent("Projects.base");
    expect(rows[0]).not.toHaveTextContent("BASE");
    expect(rows[0].querySelector("svg")).not.toBeNull();
    expect(rows[1]).not.toHaveTextContent("BASE");
    expect(rows[1].querySelector("svg")).not.toBeNull();
  });

  it("still offers create when only Projects.base shares the stem", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "Projects",
      switcherResults: [
        {
          path: "Projects.base",
          title: "Projects.base",
          score: 0,
          indices: [],
        },
      ],
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.getByText(/Create new note: Projects/)).toBeInTheDocument();
  });

  it("hides create when Projects.md already exists", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "Projects",
      switcherResults: [
        { path: "Projects.md", title: "Projects", score: 0, indices: [] },
      ],
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.queryByText(/Create new note:/)).not.toBeInTheDocument();
  });

  it("renders a recent that is not in the results with an icon and folder", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        { path: "notes/alpha.md", title: "alpha", score: 0, indices: [] },
      ],
    });
    render(
      <QuickSwitcher
        onOpen={vi.fn()}
        onCreate={vi.fn()}
        recentPaths={["notes/beta.md"]}
      />,
    );
    const rows = screen.getAllByRole("option");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("notes/beta");
    expect(rows[0].querySelector("svg")).not.toBeNull();
    expect(rows[1]).toHaveTextContent("notes/alpha");
    expect(rows[1].querySelector("svg")).not.toBeNull();
  });

  it("keeps the extension in a non-Markdown recent's title, with an icon", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [],
    });
    render(
      <QuickSwitcher
        onOpen={vi.fn()}
        onCreate={vi.fn()}
        recentPaths={["Projects.base"]}
      />,
    );
    const row = screen.getByRole("option");
    expect(row).toHaveTextContent("Projects.base");
    expect(row.querySelector("svg")).not.toBeNull();
  });

  it("reaches the last merged row by keyboard and clamps there", async () => {
    const onOpen = vi.fn();
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        { path: "notes/alpha.md", title: "alpha", score: 0, indices: [] },
        { path: "notes/beta.md", title: "beta", score: 0, indices: [] },
      ],
    });
    render(
      <QuickSwitcher
        onOpen={onOpen}
        onCreate={vi.fn()}
        recentPaths={["notes/gamma.md"]}
      />,
    );
    const input = screen.getByRole("combobox");
    // Display order is gamma (recent), alpha, beta; the third press must
    // clamp on beta instead of running past the merged list.
    await act(async () => {
      fireEvent.keyDown(input, { key: "ArrowDown" });
      fireEvent.keyDown(input, { key: "ArrowDown" });
      fireEvent.keyDown(input, { key: "ArrowDown" });
    });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(onOpen.mock.calls[0][0]).toBe("notes/beta.md");
  });

  it("restores the merged list, recents first, when the query is cleared", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(hostCall).mockResolvedValue([
        { path: "notes/alpha.md", title: "alpha", score: 0, indices: [] },
      ]);
      useSearchStore.setState({
        isSwitcherOpen: true,
        switcherQuery: "alp",
        switcherResults: [
          { path: "notes/alpha.md", title: "alpha", score: 0, indices: [] },
        ],
      });
      render(
        <QuickSwitcher
          onOpen={vi.fn()}
          onCreate={vi.fn()}
          recentPaths={["notes/gamma.md"]}
        />,
      );
      const clear = screen.getByRole("button", { name: "Clear search" });
      await act(async () => {
        fireEvent.click(clear);
        vi.advanceTimersByTime(200);
      });
      const rows = screen.getAllByRole("option");
      expect(rows).toHaveLength(2);
      expect(rows[0]).toHaveTextContent("notes/gamma");
      expect(rows[0].querySelector("svg")).not.toBeNull();
      expect(rows[1]).toHaveTextContent("notes/alpha");
    } finally {
      vi.useRealTimers();
    }
  });
});
