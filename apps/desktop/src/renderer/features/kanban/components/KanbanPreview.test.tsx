import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { KanbanPreview } from "./KanbanPreview";
import type { KanbanBoard } from "../types";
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

const BOARD: KanbanBoard = {
  frontmatter: null,
  prelude: [],
  settings: null,
  trailing_raw: [],
  trailing_newline: true,
  archive: null,
  lanes: [
    {
      heading: "## To Do\n",
      title: "To Do",
      wip_limit: 3,
      should_mark_complete: false,
      collapsed: false,
      prelude: [],
      entries: [
        {
          prefix: "- [ ] ",
          check_char: " ",
          title_raw: "Signup",
          block_id: null,
          metadata: { date: null, time: null, tags: [] },
          lines: [],
        },
      ],
    },
    {
      heading: "## Done\n",
      title: "Done",
      wip_limit: null,
      should_mark_complete: true,
      collapsed: false,
      prelude: [],
      entries: [],
    },
  ],
};

describe("KanbanPreview", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: { queries: mockQueries() },
    } as unknown as ViewServices);
  });

  afterEach(() => {
    cleanup();
    hostCall.mockReset();
    installViewServices(null);
  });

  it("renders every lane as a column and every card through CardPreview", async () => {
    hostCall.mockResolvedValue(BOARD);
    const { container } = render(
      <KanbanPreview rawContent="ignored" matchText="signup" />,
    );

    expect(await screen.findByText("To Do")).toBeTruthy();
    expect(screen.getByText("Signup")).toBeTruthy();
    expect(screen.getByText("Empty lane")).toBeTruthy();
    // The matched card is ringed, not the whole lane.
    expect(container.querySelector(".ring-1")).toBeTruthy();
  });

  it("focuses the lane when the hit is a lane heading, ringing no card", async () => {
    hostCall.mockResolvedValue(BOARD);
    const { container } = render(
      <KanbanPreview rawContent="ignored" matchText="Done" />,
    );
    expect(await screen.findByText("To Do")).toBeTruthy();
    expect(container.querySelector(".ring-1")).toBeNull();
  });

  it("focuses the card and prioritizes matching continuation line", async () => {
    const board: KanbanBoard = {
      ...BOARD,
      lanes: BOARD.lanes.map((lane, index) =>
        index === 0
          ? {
              ...lane,
              entries: lane.entries.map((entry) =>
                typeof entry === "string"
                  ? entry
                  : {
                      ...entry,
                      lines: [
                        "first unrelated note\n",
                        "second unrelated note\n",
                        "see the design notes\n",
                      ],
                    },
              ),
            }
          : lane,
      ),
    };
    hostCall.mockResolvedValue(board);
    const { container } = render(
      <KanbanPreview
        rawContent="ignored"
        query="design"
        matchText="see the design notes"
      />,
    );
    expect(await screen.findByText("To Do")).toBeTruthy();
    expect(container.querySelector(".ring-1")).toBeTruthy();
    expect(container.textContent).toContain("see the design notes");
  });

  it("renders compact mode in PreviewFrame fit=page with overflow lane badge", async () => {
    const fourLanesBoard: KanbanBoard = {
      ...BOARD,
      lanes: [
        ...BOARD.lanes,
        { ...BOARD.lanes[1]!, heading: "## Review\n", title: "Review" },
        { ...BOARD.lanes[1]!, heading: "## Archive\n", title: "Archive" },
      ],
    };
    hostCall.mockResolvedValue(fourLanesBoard);
    const { container } = render(
      <KanbanPreview variant="compact" rawContent="ignored" />,
    );
    expect(await screen.findByText("To Do")).toBeTruthy();
    expect(container.querySelector('[data-preview-frame="page"]')).toBeTruthy();
    expect(screen.getByText("+1")).toBeTruthy();
    expect(screen.queryByText("Archive")).toBeNull();
  });

  it("surfaces a parse failure instead of an empty board", async () => {
    hostCall.mockRejectedValue(new Error("boom"));
    render(<KanbanPreview rawContent="not a board" />);
    expect(
      await screen.findByText("Failed to read kanban board."),
    ).toBeTruthy();
  });
});
