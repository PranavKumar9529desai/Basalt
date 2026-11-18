import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ContextMenuState } from "@workspace/editor";
import { ContextMenu } from "./ContextMenu";

// The menu renders whatever the command registry holds; load the real editor
// table so this probes production rows, not a fixture.
beforeAll(async () => {
  await import("../../../shared/commands/editorCommands");
});

const menuState: ContextMenuState = {
  x: 10,
  y: 10,
  pos: 0,
  selection: { from: 0, to: 4, text: "some", isWord: true, hasSelection: true },
  link: null,
  media: null,
  embed: null,
  inTable: false,
  searchQuery: "some",
  inCodeBlock: false,
  blockType: { kind: "paragraph" },
  highlightColor: null,
  isReadOnly: false,
};

describe("<ContextMenu />", () => {
  it("renders the section rows and greys disabled clipboard actions out", async () => {
    const onMenuStateChange = vi.fn();
    render(
      <ContextMenu
        menuState={{
          ...menuState,
          selection: { from: 4, to: 4, text: "", isWord: false, hasSelection: false },
        }}
        onMenuStateChange={onMenuStateChange}
      />,
    );

    expect(await screen.findByText('Search for "some"')).toBeInTheDocument();
    expect(screen.getByText("Format")).toBeInTheDocument();
    expect(screen.getByText("Paragraph")).toBeInTheDocument();
    expect(screen.getByText("Insert")).toBeInTheDocument();

    const cut = screen.getByText("Cut").closest('[role="menuitem"]');
    const copy = screen.getByText("Copy").closest('[role="menuitem"]');
    expect(cut).toHaveAttribute("data-disabled");
    expect(copy).toHaveAttribute("data-disabled");

    fireEvent.click(cut as HTMLElement);
    expect(onMenuStateChange).not.toHaveBeenCalled();
  });

  it("opens a nested submenu and shows the active block's check mark", async () => {
    render(
      <ContextMenu
        menuState={{ ...menuState, blockType: { kind: "paragraph" } }}
        onMenuStateChange={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByText("Paragraph"));
    const body = await screen.findByText("Body");
    await waitFor(() =>
      expect(body.closest('[role="menuitemcheckbox"]')).toHaveAttribute(
        "aria-checked",
        "true",
      ),
    );

    fireEvent.click(screen.getByText("Format"));
    fireEvent.click(await screen.findByText("Highlight"));
    expect(await screen.findByText("Red")).toBeInTheDocument();
  });
});
