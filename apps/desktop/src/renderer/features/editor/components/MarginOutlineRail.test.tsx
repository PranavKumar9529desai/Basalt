import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { headingsRailProvider, railExtension } from "@workspace/editor";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarginOutlineRail } from "./MarginOutlineRail";

function makeView(): EditorView {
  const scanDocumentItems = () => ({
    items: [
      { kind: "heading" as const, label: "One", depth: 1, line: 1 },
      { kind: "heading" as const, label: "Two", depth: 2, line: 2 },
      { kind: "heading" as const, label: "Three", depth: 3, line: 3 },
    ],
  });
  return new EditorView({
    state: EditorState.create({
      doc: "# One\n## Two\n### Three\n",
      extensions: [
        railExtension({
          providers: [headingsRailProvider],
          scanDocumentItems,
        }),
      ],
    }),
  });
}

describe("MarginOutlineRail", () => {
  it("renders heading ticks and rows, marks the active row and activates on click", () => {
    const view = makeView();
    try {
      const { container } = render(<MarginOutlineRail view={view} />);
      expect(
        screen.getByRole("navigation", { name: "Note outline" }),
      ).toBeTruthy();
      expect(
        container.querySelector('[aria-hidden="true"]')?.getAttribute("style"),
      ).toContain("min(34px, 56vh)");
      expect(
        screen
          .getByRole("button", { name: "One" })
          .getAttribute("data-rail-active"),
      ).toBe("true");
      const button = screen.getByRole("button", { name: "Two" });
      fireEvent.click(button);
      expect(view.state.selection.main.head).toBe(
        view.state.doc.line(2).from,
      );
    } finally {
      view.destroy();
    }
  });

  it("renders nothing without an active controller or fewer than two items", () => {
    const { container } = render(<MarginOutlineRail view={null} />);
    expect(container.querySelector("nav")).toBeNull();
  });
});
