import { fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ContextMenuState } from "@workspace/editor";
import {
  createCommandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import { createKeybindingService } from "@workspace/keybindings";
import { KeybindingProvider } from "@workspace/keybindings/react";
import type { ReactElement } from "react";
import { ContextMenu } from "./ContextMenu";

const commandService = createCommandService();
const keybindingService = createKeybindingService({ commands: commandService });
const testCommandServices: CommandDeclarationServices = {
  service: commandService,
  keybindings: { register: () => ({ dispose: () => {} }) },
};

function render(ui: ReactElement) {
  return rtlRender(
    <KeybindingProvider service={keybindingService}>{ui}</KeybindingProvider>,
  );
}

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

afterEach(() => vi.restoreAllMocks());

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

const rootMenu = () =>
  document.querySelector<HTMLElement>('[data-slot="context-menu-content"]');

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
    expect(cut).toHaveAttribute("aria-disabled", "true");
    expect(copy).toHaveAttribute("aria-disabled", "true");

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
    const paragraphSubmenu = body.closest('[data-slot="context-menu-sub-content"]');
    expect(paragraphSubmenu).not.toBeNull();
    expect(paragraphSubmenu!.contains(document.activeElement)).toBe(true);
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
    fireEvent.click(await screen.findByText("Table"));
    const sixByFour = await screen.findByRole("option", { name: "6 x 4" });
    expect(screen.getByText("Insert table")).toBeInTheDocument();
    fireEvent.pointerEnter(sixByFour);
    const selectedCells = screen
      .getAllByRole("option")
      .filter((option) => option.getAttribute("aria-selected") === "true");
    expect(selectedCells).toHaveLength(24);
    expect(sixByFour).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByText("6 x 4")).toHaveLength(1);
    expect(
      screen.getByRole("option", { name: "7 x 4" }),
    ).toHaveAttribute("aria-selected", "false");
    const cell = screen.getByRole("option", { name: "2 x 2" });
    fireEvent.click(cell);

    expect(execute).toHaveBeenCalledWith("editor:insert-table", "2x2");
  });

  it("closes one submenu level per Escape and moves focus back to its trigger", async () => {
    const onMenuStateChange = vi.fn();
    render(
      <ContextMenu menuState={menuState} onMenuStateChange={onMenuStateChange} />,
    );

    fireEvent.click(await screen.findByText("Insert"));
    const insertRow = screen.getByText("Insert").closest('[role="menuitem"]');
    const submenu = insertRow?.querySelector<HTMLElement>(
      '[data-slot="context-menu-sub-content"]',
    );
    expect(submenu?.style.display).toBe("block");

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    expect(submenu?.style.display).toBe("none");
    expect(insertRow).toHaveFocus();
    expect(onMenuStateChange).not.toHaveBeenCalled();

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    expect(onMenuStateChange).toHaveBeenCalledWith(null);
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
    expect(noSuggestion).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Add to dictionary")).toBeInTheDocument();
  });

  it("moves the row highlight with the arrow keys", async () => {
    render(<ContextMenu menuState={menuState} onMenuStateChange={vi.fn()} />);
    const root = rootMenu();
    expect(root).not.toBeNull();

    const rows = () =>
      [...(rootMenu()?.querySelectorAll<HTMLElement>(':scope > [role^="menuitem"]') ?? [])];
    const enabledRows = () =>
      rows().filter((row) => row.getAttribute("aria-disabled") !== "true");

    expect(enabledRows()[0]).toHaveFocus();

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
    expect(enabledRows()[1]).toHaveFocus();

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowUp" });
    expect(enabledRows()[0]).toHaveFocus();
  });

  it("activates a row inside a submenu with Enter", async () => {
    const execute = vi.spyOn(commandService, "execute").mockReturnValue(true);
    render(<ContextMenu menuState={menuState} onMenuStateChange={vi.fn()} />);

    fireEvent.click(await screen.findByText("Insert"));
    const footnote = screen.getByText("Footnote").closest('[role="menuitem"]');
    expect(footnote).toHaveFocus();

    fireEvent.keyDown(footnote as HTMLElement, { key: "Enter" });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(String(execute.mock.calls[0]?.[0])).toMatch(/^editor:/);
  });

  it("closes an open submenu when a sibling row is hovered", async () => {
    render(<ContextMenu menuState={menuState} onMenuStateChange={vi.fn()} />);

    fireEvent.click(await screen.findByText("Paragraph"));
    const paragraphRow = screen.getByText("Paragraph").closest('[role="menuitem"]');
    const paragraphSubmenu = paragraphRow?.querySelector(
      '[data-slot="context-menu-sub-content"]',
    );
    expect((paragraphSubmenu as HTMLElement).style.display).toBe("block");

    fireEvent.pointerEnter(screen.getByText("Format").closest('[role="menuitem"]') as HTMLElement);
    const formatSubmenu = screen
      .getByText("Format")
      .closest('[role="menuitem"]')
      ?.querySelector('[data-slot="context-menu-sub-content"]');
    expect((paragraphSubmenu as HTMLElement).style.display).toBe("none");
    expect((formatSubmenu as HTMLElement).style.display).toBe("block");
  });
});
