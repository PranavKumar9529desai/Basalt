import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { headingsRailProvider, railExtension, type RailProvider } from "@workspace/editor";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarginOutlineRail } from "./MarginOutlineRail";

const SECTIONED: RailProvider = {
  id: "links",
  section: { id: "links", label: "Links", order: 1 },
  collect: () => [
    {
      id: "link:1",
      kind: "link",
      role: "heading",
      label: "Target note",
      depth: 1,
      anchor: { line: 3 },
    },
  ],
};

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
          providers: [headingsRailProvider, SECTIONED],
          scanDocumentItems,
        }),
      ],
    }),
  });
}

describe("MarginOutlineRail", () => {
  it("renders heading ticks, flat rows and labeled section headers and activates on click", () => {
    const view = makeView();
    try {
      const { container } = render(<MarginOutlineRail view={view} tabId="tab-1" />);
      expect(screen.getByRole("navigation", { name: "Note outline" })).toBeTruthy();
      expect(screen.getByText("Links")).toBeTruthy();
      expect(container.querySelector('[aria-hidden="true"]')?.getAttribute("style")).toContain(
        "min(",
      );
      const button = screen.getByRole("button", { name: "Two" });
      expect(button.getAttribute("aria-current")).toBeNull();
      expect(
        screen.getByRole("button", { name: "One" }).getAttribute("aria-current"),
      ).toBe("location");
      fireEvent.click(button);
      expect(view.state.selection.main.head).toBe(view.state.doc.line(2).from);
    } finally {
      view.destroy();
    }
  });

  it("renders nothing without an active controller or fewer than two items", () => {
    const { container } = render(<MarginOutlineRail view={null} tabId="tab-1" />);
    expect(container.querySelector("nav")).toBeNull();
  });
});
