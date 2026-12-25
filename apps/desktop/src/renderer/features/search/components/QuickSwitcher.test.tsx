import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";

import { createSearchController } from "../lib/searchController";
const useSearchStore = createSearchController();
import { QuickSwitcher } from "./QuickSwitcher";
const { hostCall } = vi.hoisted(() => ({
  hostCall: vi.fn<(endpoint: string, args?: unknown) => Promise<unknown>>(
    async () => [],
  ),
}));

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
    installViewServices({
      directTransport: {
        send: async (endpoint: string, args?: unknown) => ({
          ok: true,
          value: await hostCall(endpoint, args),
        }),
      },
    } as unknown as ViewServices);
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
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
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
    render(<QuickSwitcher search={useSearchStore} onOpen={onOpen} onCreate={onCreate} />);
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
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={onCreate} />);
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
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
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
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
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
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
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
      render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
      await act(async () => {
        fireEvent.input(screen.getByRole("combobox"), {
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
    render(<QuickSwitcher search={useSearchStore} onOpen={onOpen} onCreate={vi.fn()} />);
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
      <QuickSwitcher search={useSearchStore}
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

  it("renders a path query as one left-to-right path string without .md or section labels", () => {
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
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
    const row = screen.getByRole("option");
    expect(row).toHaveTextContent("Fleeting/Maths/chapter 6");
    expect(row).not.toHaveTextContent(".md");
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
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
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
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
    const rows = screen.getAllByRole("option");
    expect(rows[0]).toHaveTextContent("Projects.base");
    expect(rows[0]).not.toHaveTextContent("BASE");
    expect(rows[0].querySelector("svg")).not.toBeNull();
    expect(rows[1]).not.toHaveTextContent("BASE");
    expect(rows[1].querySelector("svg")).not.toBeNull();
  });

  it("hides the fallback create row while ordinary candidates exist", () => {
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
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.queryByText(/Create new note:/)).not.toBeInTheDocument();
  });

  it("hides create when Projects.md already exists", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "Projects",
      switcherResults: [
        { path: "Projects.md", title: "Projects", score: 0, indices: [] },
      ],
    });
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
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
      <QuickSwitcher search={useSearchStore}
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
      <QuickSwitcher search={useSearchStore}
        onOpen={vi.fn()}
        onCreate={vi.fn()}
        recentPaths={["Projects.base"]}
      />,
    );
    const row = screen.getByRole("option");
    expect(row).toHaveTextContent("Projects.base");
    expect(row.querySelector("svg")).not.toBeNull();
  });

  it("wraps keyboard navigation through the merged recents and result rows", async () => {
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
      <QuickSwitcher search={useSearchStore}
        onOpen={onOpen}
        onCreate={vi.fn()}
        recentPaths={["notes/gamma.md"]}
      />,
    );
    const input = screen.getByRole("combobox");
    // Display order is gamma (recent), alpha, beta. Moving past either end
    // wraps to the opposite end of the merged list.
    await act(async () => {
      fireEvent.keyDown(input, { key: "ArrowDown" });
      fireEvent.keyDown(input, { key: "ArrowDown" });
      fireEvent.keyDown(input, { key: "ArrowDown" });
      fireEvent.keyDown(input, { key: "ArrowUp" });
    });
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      "quick-switcher-results-item-2",
    );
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
        <QuickSwitcher search={useSearchStore}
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

  it("leads with at most 20 MRU recents and reuses matching rich result rows", () => {
    const recentPaths = Array.from(
      { length: 24 },
      (_, index) => `notes/recent-${index}.md`,
    );
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        {
          path: "notes/recent-1.md",
          title: "recent-1",
          folder: "Rich",
          score: 0,
          indices: [],
        },
        { path: "notes/extra.md", title: "extra", score: 0, indices: [] },
      ],
    });
    render(
      <QuickSwitcher search={useSearchStore}
        onOpen={vi.fn()}
        onCreate={vi.fn()}
        recentPaths={recentPaths}
      />,
    );
    const rows = screen.getAllByRole("option");
    expect(rows).toHaveLength(20);
    expect(rows[0]).toHaveTextContent("notes/recent-0");
    expect(rows[1]).toHaveTextContent("Rich/recent-1");
    expect(
      rows.filter((row) => /(^|\/)recent-1$/.test(row.textContent ?? "")),
    ).toHaveLength(1);
    expect(screen.queryByText("extra")).not.toBeInTheDocument();
  });

  it("deduplicates rich results against recents and appends the rest", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        {
          path: "notes/alpha.md",
          title: "alpha",
          folder: "Rich",
          score: 0,
          indices: [],
        },
        { path: "notes/beta.md", title: "beta", score: 0, indices: [] },
      ],
    });
    render(
      <QuickSwitcher search={useSearchStore}
        onOpen={vi.fn()}
        onCreate={vi.fn()}
        recentPaths={["notes/alpha.md"]}
      />,
    );
    const rows = screen.getAllByRole("option");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Rich/alpha");
    expect(rows[1]).toHaveTextContent("notes/beta");
    expect(
      rows.filter((row) => row.textContent?.includes("alpha")),
    ).toHaveLength(1);
  });

  it("caps non-empty query results at 20 rows", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "note",
      switcherResults: Array.from({ length: 25 }, (_, index) => ({
        path: `notes/note-${index}.md`,
        title: `note-${index}`,
        score: 0,
        indices: [],
      })),
    });
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.getAllByRole("option")).toHaveLength(20);
  });

  it("offers the create row only for non-empty queries with no ordinary rows", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "   ",
      switcherResults: [],
    });
    const { rerender } = render(
      <QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />,
    );
    expect(screen.queryByText(/Create new note:/)).not.toBeInTheDocument();

    useSearchStore.setState({ switcherQuery: "beta" });
    rerender(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
    const input = screen.getByRole("combobox");
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      "quick-switcher-create",
    );
    expect(screen.getByRole("option")).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("Shift+Enter creates the trimmed query regardless of the highlighted row", async () => {
    const onCreate = vi.fn().mockResolvedValue(true);
    const onOpen = vi.fn();
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "  beta  ",
      switcherResults: [
        { path: "notes/other.md", title: "other", score: 0, indices: [] },
      ],
    });
    render(<QuickSwitcher search={useSearchStore} onOpen={onOpen} onCreate={onCreate} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    });
    expect(onCreate).toHaveBeenCalledWith("beta");
    expect(onOpen).not.toHaveBeenCalled();
    expect(useSearchStore.getState().isSwitcherOpen).toBe(false);
  });

  it.each([
    { name: "Mod+Shift+Enter", mods: { metaKey: true }, mode: "tab" },
    {
      name: "Mod+Alt+Shift+Enter",
      mods: { metaKey: true, altKey: true },
      mode: "split",
    },
  ])("creates into the modified target with $name", async ({ mods, mode }) => {
    const onCreate = vi.fn().mockResolvedValue(true);
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "beta",
      switcherResults: [],
    });
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={onCreate} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.keyDown(input, {
        key: "Enter",
        shiftKey: true,
        ...mods,
      });
    });
    expect(onCreate).toHaveBeenCalledWith("beta", { mode });
    expect(useSearchStore.getState().isSwitcherOpen).toBe(false);
  });

  it("keeps the switcher open when canonical creation rejects a collision", async () => {
    const onCreate = vi.fn().mockResolvedValue(false);
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "Projects",
      switcherResults: [
        { path: "Projects.md", title: "Projects", score: 0, indices: [] },
      ],
    });
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={onCreate} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    });
    expect(onCreate).toHaveBeenCalledWith("Projects");
    expect(screen.getByText("Could not create note")).toBeInTheDocument();
    expect(useSearchStore.getState().isSwitcherOpen).toBe(true);
  });

  it("opens a result in a new tab on middle click", async () => {
    const onOpen = vi.fn();
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        { path: "notes/alpha.md", title: "alpha", score: 0, indices: [] },
      ],
    });
    render(<QuickSwitcher search={useSearchStore} onOpen={onOpen} onCreate={vi.fn()} />);
    const row = screen.getByRole("option");
    await act(async () => {
      fireEvent(row, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    });
    expect(onOpen).toHaveBeenCalledWith("notes/alpha.md", { mode: "tab" });
    expect(useSearchStore.getState().isSwitcherOpen).toBe(false);
  });

  it.each<{ name: string; mods: MouseEventInit; mode: string }>([
    { name: "plain click", mods: {}, mode: "current" },
    { name: "Mod+click", mods: { metaKey: true }, mode: "tab" },
    {
      name: "Mod+Alt+click",
      mods: { metaKey: true, altKey: true },
      mode: "split",
    },
  ])("confirms a row with $name using the canonical leaf mode", async ({
    mods,
    mode,
  }) => {
    const onOpen = vi.fn();
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "",
      switcherResults: [
        { path: "notes/alpha.md", title: "alpha", score: 0, indices: [] },
      ],
    });
    render(<QuickSwitcher search={useSearchStore} onOpen={onOpen} onCreate={vi.fn()} />);
    const row = screen.getByRole("option");
    await act(async () => {
      fireEvent.click(row, mods);
    });
    expect(onOpen).toHaveBeenCalledWith("notes/alpha.md", { mode });
  });

  it("Tab fills from the highlighted row, appends / when unchanged, and reruns search", async () => {
    const alpha = {
      path: "notes/alpha.md",
      title: "alpha",
      score: 1,
      indices: [],
    };
    vi.mocked(hostCall).mockResolvedValue([alpha]);
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "alp",
      switcherResults: [alpha],
    });
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.keyDown(input, { key: "Tab" });
    });
    expect(useSearchStore.getState().switcherQuery).toBe("alpha");
    expect(hostCall).toHaveBeenLastCalledWith("suggest", {
      query: "alpha",
      mode: "open",
      limit: 20,
    });

    await act(async () => {
      fireEvent.keyDown(input, { key: "Tab" });
    });
    expect(useSearchStore.getState().switcherQuery).toBe("alpha/");
    expect(hostCall).toHaveBeenLastCalledWith("suggest", {
      query: "alpha/",
      mode: "open",
      limit: 20,
    });
  });

  it("ignores Tab on the create row", () => {
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "beta",
      switcherResults: [],
    });
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={vi.fn()} />);
    const input = screen.getByRole("combobox");
    fireEvent.keyDown(input, { key: "Tab" });
    expect(useSearchStore.getState().switcherQuery).toBe("beta");
    expect(hostCall).not.toHaveBeenCalled();
  });

  it("ignores Tab and Shift+Enter during IME composition", () => {
    const onCreate = vi.fn();
    useSearchStore.setState({
      isSwitcherOpen: true,
      switcherQuery: "alp",
      switcherResults: [
        { path: "notes/alpha.md", title: "alpha", score: 0, indices: [] },
      ],
    });
    render(<QuickSwitcher search={useSearchStore} onOpen={vi.fn()} onCreate={onCreate} />);
    const input = screen.getByRole("combobox");
    fireEvent.keyDown(input, { key: "Tab", isComposing: true });
    fireEvent.keyDown(input, {
      key: "Enter",
      shiftKey: true,
      isComposing: true,
    });
    expect(useSearchStore.getState().switcherQuery).toBe("alp");
    expect(onCreate).not.toHaveBeenCalled();
    expect(hostCall).not.toHaveBeenCalled();
  });
});
