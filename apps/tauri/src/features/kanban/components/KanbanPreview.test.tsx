import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KanbanPreview } from "./KanbanPreview";
import type { KanbanBoard } from "../types";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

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
  afterEach(() => {
    cleanup();
    invoke.mockReset();
  });

  it("renders every lane as a column and every card through CardPreview", async () => {
    invoke.mockResolvedValue(BOARD);
    const { container } = render(
      <KanbanPreview rawContent="ignored" matchText="signup" />,
    );

    expect(await screen.findByText(/2 lanes · 1 card/)).toBeTruthy();
    expect(screen.getByText("Signup")).toBeTruthy();
    expect(screen.getByText("Empty lane")).toBeTruthy();
    // The matched card is ringed, not the whole lane.
    expect(container.querySelector(".ring-1")).toBeTruthy();
  });

  it("focuses the lane when the hit is a lane heading, ringing no card", async () => {
    invoke.mockResolvedValue(BOARD);
    const { container } = render(
      <KanbanPreview rawContent="ignored" matchText="Done" />,
    );
    expect(await screen.findByText(/2 lanes · 1 card/)).toBeTruthy();
    expect(container.querySelector(".ring-1")).toBeNull();
  });

  it("focuses the card when the hit is a continuation line", async () => {
    const board: KanbanBoard = {
      ...BOARD,
      lanes: BOARD.lanes.map((lane, index) =>
        index === 0
          ? {
              ...lane,
              entries: lane.entries.map((entry) =>
                typeof entry === "string"
                  ? entry
                  : { ...entry, lines: ["see the design notes\n"] },
              ),
            }
          : lane,
      ),
    };
    invoke.mockResolvedValue(board);
    const { container } = render(
      <KanbanPreview rawContent="ignored" matchText="see the design notes" />,
    );
    expect(await screen.findByText(/2 lanes · 1 card/)).toBeTruthy();
    expect(container.querySelector(".ring-1")).toBeTruthy();
  });

  it("surfaces a parse failure instead of an empty board", async () => {
    invoke.mockRejectedValue(new Error("boom"));
    render(<KanbanPreview rawContent="not a board" />);
    expect(await screen.findByText("Failed to read kanban board.")).toBeTruthy();
  });
});
