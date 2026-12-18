import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ContextMenuState } from "@workspace/editor";
import {
  commandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import { ContextMenu } from "./ContextMenu";

const testCommandServices: CommandDeclarationServices = {
  service: commandService,
  keybindings: { register: () => ({ dispose: () => {} }) },
};

beforeAll(async () => {
  const { editorCommandDeclarationsAll } = await import(
    "../../../shared/commands/editorCommands"
  );
  const { editorContextSubmenus } = await import(
    "../../../shared/commands/editorMenuLayout"
  );
  for (const submenu of editorContextSubmenus()) {
    commandService.registerContextSubmenu(submenu);
  }
  defineCommands(editorCommandDeclarationsAll(), testCommandServices);
}, 60000);

afterEach(() => vi.unstubAllEnvs());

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
    const red = await screen.findByText("Red");
    expect(red).toBeInTheDocument();
    expect(red.previousElementSibling?.firstElementChild).toHaveStyle({
      backgroundColor: "var(--sat-swatch-red)",
    });
  });

  it("opens the table size picker on Insert ▸ Table and runs the command with the picked size", async () => {
    const execute = vi.spyOn(commandService, "execute").mockReturnValue(true);
    render(
      <ContextMenu
        menuState={{ ...menuState, blockType: { kind: "paragraph" } }}
        onMenuStateChange={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByText("Insert"));
    const table = await screen.findByText("Table");
    fireEvent.click(table);
    const sixByFour = await screen.findByRole("option", {
      name: "6 x 4",
    });
    expect(screen.getByText("Insert table")).toBeInTheDocument();
    fireEvent.mouseEnter(sixByFour);
    const selectedCells = screen
      .getAllByRole("option")
      .filter((option) => option.getAttribute("aria-selected") === "true");
    expect(selectedCells).toHaveLength(24);
    expect(sixByFour).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByText("6 x 4")).toHaveLength(1);
    expect(
      screen.getByRole("option", { name: "7 x 4" }),
    ).toHaveAttribute("aria-selected", "false");
    expect(
      screen.getByRole("option", { name: "8 x 4" }),
    ).toHaveAttribute("aria-selected", "false");
    const cell = await screen.findByRole("option", {
      name: "2 x 2",
    });
    fireEvent.click(cell);

    expect(execute).toHaveBeenCalledWith("editor:insert-table", "2x2");
    execute.mockRestore();
  });

  it("forwards the selected table size from the vanilla prototype", async () => {
    const execute = vi.spyOn(commandService, "execute").mockReturnValue(true);
    vi.stubEnv("VITE_CONTEXT_MENU_RENDERER", "vanilla");
    render(
      <ContextMenu
        menuState={{ ...menuState, blockType: { kind: "paragraph" } }}
        onMenuStateChange={vi.fn()}
      />,
    );

    const insert = await screen.findByText("Insert");
    fireEvent.pointerEnter(insert.closest('[role="menuitem"]') as HTMLElement);
    const table = await screen.findByText("Table");
    fireEvent.pointerEnter(table.closest('[role="menuitem"]') as HTMLElement);
    const cell = await screen.findByRole("option", { name: "2 x 2" });
    fireEvent.click(cell);

    expect(execute).toHaveBeenCalledWith("editor:insert-table", "2x2");
    execute.mockRestore();
  });

  it("renders spelling suggestions, dispatches replacement transaction, and invokes Add to dictionary", async () => {
    const dispatch = vi.fn();
    const focus = vi.fn();
    const fakeView = { hasFocus: false, focus, dispatch } as unknown as import("@codemirror/view").EditorView;
    const onMenuStateChange = vi.fn();

    render(
      <ContextMenu
        menuState={{
          ...menuState,
          spelling: {
            word: "speling",
            from: 0,
            to: 7,
            suggestions: ["spelling", "spewing", "selling"],
          },
        }}
        onMenuStateChange={onMenuStateChange}
        view={fakeView}
      />,
    );

    const suggestion = await screen.findByText("spelling");
    expect(screen.getByText("Add to dictionary")).toBeInTheDocument();
    fireEvent.click(suggestion);

    expect(focus).toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({
      changes: { from: 0, to: 7, insert: "spelling" },
      selection: { anchor: 8 },
    });
    expect(onMenuStateChange).toHaveBeenCalledWith(null);
  });

  it("renders disabled No suggestion row when suggestions array is empty", async () => {
    render(
      <ContextMenu
        menuState={{
          ...menuState,
          spelling: {
            word: "xyzzyplugh",
            from: 0,
            to: 10,
            suggestions: [],
          },
        }}
        onMenuStateChange={vi.fn()}
      />,
    );

    const noSuggestion = (await screen.findByText("No suggestion")).closest(
      '[role="menuitem"]',
    );
    expect(noSuggestion).toHaveAttribute("data-disabled");
    expect(screen.getByText("Add to dictionary")).toBeInTheDocument();
  });
});
