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

// @tanstack/react-virtual measures the scroll element via offsetHeight /
// offsetWidth, which are 0 in jsdom. Force a viewport so rows render.
beforeAll(() => {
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
      switcherSelectedIndex: 0,
      switcherCanCreate: false,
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
      switcherSelectedIndex: 0,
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
      switcherSelectedIndex: 0,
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
      switcherSelectedIndex: 0,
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
      switcherSelectedIndex: 0,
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
      switcherSelectedIndex: 0,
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
      switcherSelectedIndex: 0,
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
      switcherSelectedIndex: 0,
    });
    render(<QuickSwitcher onOpen={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.queryByText(/Create new note:/)).not.toBeInTheDocument();
  });
});
