import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../hooks/useKanbanBoard", () => ({
  useKanbanBoard: () => ({
    board: { lanes: [{ title: "To Do", entries: [] }], archive: null },
    isLoaded: true,
    hasConflict: false,
    applyMutation: vi.fn(),
    resolveConflictKeepMine: vi.fn(),
    resolveConflictReload: vi.fn(),
  }),
}));

vi.mock("../hooks/useKanbanDnd", () => ({
  useKanbanDnd: () => ({}),
}));

vi.mock("../store", () => ({
  useBoardPrefsStore: (
    selector: (state: {
      laneWidth: number;
      newCardPosition: "top" | "bottom";
      hideDates: boolean;
      hideTags: boolean;
    }) => unknown,
  ) =>
    selector({
      laneWidth: 280,
      newCardPosition: "bottom",
      hideDates: false,
      hideTags: false,
    }),
}));

vi.mock("./Board", () => ({
  Board: (props: {
    freshLaneIndex: number | null;
    onAddLane: (title: string) => void;
  }) => (
    <div data-testid="board" data-fresh={String(props.freshLaneIndex)}>
      <button type="button" onClick={() => props.onAddLane("New lane")}>
        Add lane
      </button>
    </div>
  ),
}));

vi.mock("./KanbanArchive", () => ({
  KanbanArchive: () => null,
}));

vi.mock("./KanbanSettings", () => ({
  KanbanSettings: () => null,
}));

import { KanbanView } from "./KanbanView";

const TAB = {
  id: "tab-kanban",
  path: "boards/one.kanban.md",
  title: "one",
  viewType: "kanban",
};

describe("KanbanView document switches", () => {
  afterEach(() => cleanup());

  it("resets fresh-lane UI state when the same leaf navigates to another board", () => {
    const view = render(<KanbanView tab={TAB} leafId="leaf-1" />);
    fireEvent.click(screen.getByRole("button", { name: "Add lane" }));
    expect(screen.getByTestId("board").getAttribute("data-fresh")).toBe("1");

    view.rerender(
      <KanbanView
        tab={{
          ...TAB,
          path: "boards/two.kanban.md",
          title: "two",
          docEpoch: 2,
        }}
        leafId="leaf-1"
      />,
    );
    expect(screen.getByTestId("board").getAttribute("data-fresh")).toBe("null");
  });
});
