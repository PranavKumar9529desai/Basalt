import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ViewTabInfo } from "@workspace/views";
import { LeafHeaderTitle } from "./LeafHeaderTitle";
import * as activeEditor from "../actions/activeEditor";

vi.mock("../actions/activeEditor", () => ({
  resolveActiveController: vi.fn(),
}));

const tab: ViewTabInfo = {
  id: "tab:Work/Report.md",
  path: "Work/Report.md",
  title: "Report.md",
};

function expectChromeLess(el: HTMLElement) {
  const tokens = el.className.split(/\s+/);
  // A zero-width border wins over any adapter border color/width token.
  const zeroBorder = tokens.some(
    (token) => token === "border-0" || token === "border-none",
  );
  const invalid = el.getAttribute("aria-invalid") !== null;
  const chrome = tokens.filter((token) => {
    if (token === "border") return !zeroBorder;
    if (
      token.startsWith("border-") &&
      token !== "border-0" &&
      token !== "border-none"
    ) {
      return !zeroBorder;
    }
    if (token.includes("ring-") && !token.endsWith("ring-0")) {
      // aria-invalid ring tokens never paint on a valid rename input.
      return !(token.startsWith("aria-invalid:") && !invalid);
    }
    if (token.startsWith("shadow-") && token !== "shadow-none") return true;
    if (token.startsWith("bg-") && token !== "bg-transparent") return true;
    return false;
  });
  expect(chrome).toEqual([]);
}

describe("LeafHeaderTitle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders breadcrumbs and note name with active state styling", () => {
    const onReveal = vi.fn();
    render(
      <LeafHeaderTitle
        tab={tab}
        breadcrumbs={[{ name: "Work", path: "Work" }]}
        nameStem="Report"
        displayTitle="Work / Report"
        canEdit={true}
        isActive={true}
        onRevealFolder={onReveal}
      />,
    );

    const folderBtn = screen.getByRole("button", { name: "Folder Work" });
    expect(folderBtn).toBeInTheDocument();
    fireEvent.click(folderBtn);
    expect(onReveal).toHaveBeenCalledWith("Work");

    expect(
      screen.getByRole("button", { name: "Rename Work / Report" }),
    ).toBeInTheDocument();
  });

  it("cancels editing on Escape without calling rename", () => {
    const renameNote = vi.fn();
    render(
      <LeafHeaderTitle
        tab={tab}
        nameStem="Report"
        displayTitle="Report"
        canEdit={true}
        renameNote={renameNote}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename Report" }));
    const input = screen.getByRole("textbox", { name: "Note title" });
    expectChromeLess(input);
    fireEvent.change(input, { target: { value: "Changed" } });
    fireEvent.keyDown(input, { key: "Escape" });

    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(renameNote).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Rename Report" })).toBeInTheDocument();
  });

  it("commits and transfers focus on Tab key", async () => {
    const focusBodyFromTitle = vi.fn();
    vi.mocked(activeEditor.resolveActiveController).mockReturnValue({
      focusBodyFromTitle,
      // The commit path reads the caret it is transferring to.
      getView: () => ({ state: { selection: { main: { head: 0 } } } }),
    } as never);

    const renameNote = vi.fn().mockResolvedValue({ ok: true, path: "Work/Final.md" });
    render(
      <LeafHeaderTitle
        tab={tab}
        nameStem="Report"
        displayTitle="Report"
        canEdit={true}
        renameNote={renameNote}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename Report" }));
    const input = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.change(input, { target: { value: "Final" } });
    fireEvent.keyDown(input, { key: "Tab" });

    expect(renameNote).toHaveBeenCalledWith({ id: tab.id, path: tab.path }, "Final");
    await screen.findByRole("button", { name: "Rename Report" });
    expect(focusBodyFromTitle).toHaveBeenCalledWith(0);
  });

  it("transfers focus to the body on Enter after a creation rename", async () => {
    const focusBodyFromTitle = vi.fn();
    vi.mocked(activeEditor.resolveActiveController).mockReturnValue({
      focusBodyFromTitle,
      getView: () => ({ state: { selection: { main: { head: 12 } } } }),
    } as never);

    const renameNote = vi.fn().mockResolvedValue({ ok: true, path: "Work/Final.md" });
    render(
      <LeafHeaderTitle
        tab={tab}
        nameStem="Report"
        displayTitle="Report"
        canEdit={true}
        renameNote={renameNote}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename Report" }));
    const input = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.change(input, { target: { value: "Final" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await screen.findByRole("button", { name: "Rename Report" });
    expect(focusBodyFromTitle).toHaveBeenCalledWith(12);
  });

  it("shows an error when attempting to commit an empty name", () => {
    const renameNote = vi.fn();
    render(
      <LeafHeaderTitle
        tab={tab}
        nameStem="Report"
        displayTitle="Report"
        canEdit={true}
        renameNote={renameNote}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename Report" }));
    const input = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByText("name cannot be empty")).toBeInTheDocument();
    expect(renameNote).not.toHaveBeenCalled();
  });

  it("surfaces rename failure errors without exiting edit mode", async () => {
    const renameNote = vi.fn().mockResolvedValue({
      ok: false,
      error: "File already exists",
    });
    render(
      <LeafHeaderTitle
        tab={tab}
        nameStem="Report"
        displayTitle="Report"
        canEdit={true}
        renameNote={renameNote}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename Report" }));
    const input = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.change(input, { target: { value: "Existing" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText("File already exists")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Note title" })).toBeInTheDocument();
  });

  it("does not enter edit mode for markdown tabs with renameOnOpen", () => {
    const onConsume = vi.fn();
    render(
      <LeafHeaderTitle
        tab={{ ...tab, renameOnOpen: true }}
        nameStem="Report"
        displayTitle="Report"
        canEdit={true}
        onConsumeRenameOnOpen={onConsume}
      />,
    );

    expect(screen.queryByRole("textbox", { name: "Note title" })).not.toBeInTheDocument();
    expect(onConsume).not.toHaveBeenCalled();
  });

  it("auto-edits non-markdown tabs with renameOnOpen once and consumes the flag", () => {
    const onConsume = vi.fn();
    const canvasTab: ViewTabInfo = {
      id: "tab:Work/Board.canvas",
      path: "Work/Board.canvas",
      title: "Board.canvas",
      renameOnOpen: true,
    };
    const { rerender } = render(
      <LeafHeaderTitle
        tab={canvasTab}
        nameStem="Board"
        displayTitle="Board"
        canEdit={true}
        onConsumeRenameOnOpen={onConsume}
      />,
    );

    expect(screen.getByRole("textbox", { name: "Note title" })).toHaveFocus();
    expect(onConsume).toHaveBeenCalledTimes(1);
    expect(onConsume).toHaveBeenCalledWith(canvasTab.id);

    // Switching away and back after consumption must not re-enter edit mode.
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Note title" }), {
      key: "Escape",
    });
    rerender(
      <LeafHeaderTitle
        tab={{
          id: "tab:Work/Other.canvas",
          path: "Work/Other.canvas",
          title: "Other.canvas",
          renameOnOpen: true,
        }}
        nameStem="Other"
        displayTitle="Other"
        canEdit={true}
        onConsumeRenameOnOpen={onConsume}
      />,
    );
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Note title" }), {
      key: "Escape",
    });
    rerender(
      <LeafHeaderTitle
        tab={{ ...canvasTab, renameOnOpen: undefined }}
        nameStem="Board"
        displayTitle="Board"
        canEdit={true}
        onConsumeRenameOnOpen={onConsume}
      />,
    );

    expect(screen.queryByRole("textbox", { name: "Note title" })).not.toBeInTheDocument();
  });
});
