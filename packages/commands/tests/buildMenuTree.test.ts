import { describe, expect, it } from "vitest";
import type {
  Command,
  CommandContextMenuGroup,
  MenuItemNode,
} from "../src/types";
import { buildContextMenuTree } from "../src/menu/buildMenuTree";

const command = (id: string, group: CommandContextMenuGroup): Command => ({
  id,
  name: id,
  contextMenu: { group },
});

const submenuOwner: Command = {
  id: "highlight",
  name: "Highlight",
  contextSubmenus: [{ id: "highlight", title: "Highlight" }],
};

const inSubmenu = (id: string, group: CommandContextMenuGroup): Command => ({
  id,
  name: id,
  contextMenu: { group, submenu: "highlight" },
});

const shape = (nodes: MenuItemNode[]): string[] =>
  nodes.map((node) =>
    node.type === "separator"
      ? "|"
      : node.type === "submenu"
        ? node.id
        : node.command.name,
  );

describe("buildContextMenuTree separators", () => {
  it("keeps one line between groups", () => {
    const tree = buildContextMenuTree(
      [
        command("paste", "clipboard"),
        command("bold", "format"),
        command("italic", "format"),
      ],
      {},
    );
    expect(shape(tree)).toEqual(["paste", "|", "bold", "italic"]);
  });

  it("drops a leading separator left by a submenu-only first group", () => {
    const tree = buildContextMenuTree(
      [
        submenuOwner,
        inSubmenu("red", "clipboard"),
        command("bold", "format"),
      ],
      {},
    );
    expect(shape(tree)).toEqual(["bold", "|", "highlight"]);
  });

  it("drops a separator when the only group became a submenu", () => {
    const tree = buildContextMenuTree(
      [submenuOwner, inSubmenu("red", "format")],
      {},
    );
    expect(shape(tree)).toEqual(["highlight"]);
  });

  it("keeps one line before a submenu after top-level groups", () => {
    const tree = buildContextMenuTree(
      [
        submenuOwner,
        inSubmenu("red", "format"),
        command("bold", "format"),
        command("paste", "clipboard"),
      ],
      {},
    );
    expect(shape(tree)).toEqual(["paste", "|", "bold", "|", "highlight"]);
  });
});
