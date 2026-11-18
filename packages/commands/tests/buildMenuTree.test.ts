import { describe, expect, it } from "vitest";
import type {
  Command,
  CommandContextMenuConfig,
  CommandContextMenuGroup,
  ContextSubmenuDefinition,
  MenuItemNode,
} from "../src/types";
import { buildContextMenuTree } from "../src/menu/buildMenuTree";

const command = (
  id: string,
  group: CommandContextMenuGroup,
  config: Partial<CommandContextMenuConfig<Record<string, unknown>>> = {},
): Command => ({
  id,
  name: id,
  contextMenu: { group, ...config },
});

const submenu = (
  id: string,
  config: Partial<ContextSubmenuDefinition> = {},
): ContextSubmenuDefinition => ({ id, title: id, ...config });

const shape = (nodes: MenuItemNode[]): string[] =>
  nodes.map((node) =>
    node.type === "separator"
      ? "|"
      : node.type === "submenu"
        ? `${node.id}>${shape(node.children).join(",")}`
        : node.label,
  );

describe("buildContextMenuTree sections", () => {
  it("renders sections in menu order, not registration order", () => {
    const tree = buildContextMenuTree(
      [
        command("paste", "clipboard"),
        command("bold", "editor"),
        command("add-link", "link"),
      ],
      [],
      {},
    );
    expect(shape(tree)).toEqual(["add-link", "|", "bold", "|", "paste"]);
  });

  it("keeps one separator between sections and none inside one", () => {
    const tree = buildContextMenuTree(
      [
        command("bold", "editor"),
        command("italic", "editor"),
        command("paste", "clipboard"),
        command("copy", "clipboard"),
      ],
      [],
      {},
    );
    expect(shape(tree)).toEqual(["bold", "italic", "|", "paste", "copy"]);
  });

  it("hides rows whose `when` rejects the context", () => {
    const tree = buildContextMenuTree(
      [
        command("cut", "clipboard", { when: (ctx) => Boolean(ctx.hasSelection) }),
        command("paste", "clipboard"),
      ],
      [],
      { hasSelection: false },
    );
    expect(shape(tree)).toEqual(["paste"]);
  });

  it("hides a submenu whose `when` rejects the context", () => {
    const tree = buildContextMenuTree(
      [
        command("bold", "editor", { submenu: "format" }),
        command("paste", "clipboard"),
      ],
      [
        submenu("format", {
          group: "editor",
          title: "Format",
          when: (ctx) => !ctx.isReadOnly,
        }),
      ],
      { isReadOnly: true },
    );
    expect(shape(tree)).toEqual(["paste"]);
  });

  it("supports separator clusters inside a section", () => {
    const tree = buildContextMenuTree(
      [
        command("bold", "editor"),
        command("clear", "editor", { order: 2, separatorBefore: true }),
      ],
      [],
      {},
    );
    expect(shape(tree)).toEqual(["bold", "|", "clear"]);
  });
});

describe("buildContextMenuTree submenus", () => {
  it("places a submenu inline by order instead of appending it", () => {
    const tree = buildContextMenuTree(
      [
        command("search", "editor", { order: 1 }),
        command("bold", "editor", { submenu: "format", order: 1 }),
        command("italic", "editor", { submenu: "format", order: 2 }),
      ],
      [submenu("format", { group: "editor", order: 2, title: "Format" })],
      {},
    );
    expect(shape(tree)).toEqual(["search", "format>bold,italic"]);
  });

  it("nests submenus through `parent`", () => {
    const tree = buildContextMenuTree(
      [command("red", "editor", { submenu: "highlight", label: "Red" })],
      [
        submenu("format", { group: "editor", title: "Format" }),
        submenu("highlight", { parent: "format", title: "Highlight" }),
      ],
      {},
    );
    expect(shape(tree)).toEqual(["format>highlight>Red"]);
  });

  it("drops an empty submenu and its parent", () => {
    const tree = buildContextMenuTree(
      [command("paste", "clipboard")],
      [
        submenu("format", { group: "editor", title: "Format" }),
        submenu("highlight", { parent: "format", title: "Highlight" }),
      ],
      {},
    );
    expect(shape(tree)).toEqual(["paste"]);
  });

  it("does not hang on a parent cycle", () => {
    const tree = buildContextMenuTree(
      [command("red", "editor", { submenu: "a" })],
      [
        submenu("a", { group: "editor", title: "A" }),
        submenu("b", { parent: "a", title: "B" }),
        submenu("a", { parent: "b", title: "A again" }),
      ],
      {},
    );
    // The branch that would close the cycle stops at its already-visited id.
    expect(shape(tree)).toEqual(["a>red,b>a>red"]);
  });
});

describe("buildContextMenuTree row state", () => {
  it("resolves labelFor, checked and disabled from the context", () => {
    const tree = buildContextMenuTree(
      [
        command("heading", "editor", {
          label: "Heading",
          checked: (ctx) => ctx.blockType === "heading",
          disabled: (ctx) => ctx.readOnly === true,
        }),
        command("search", "editor", {
          labelFor: (ctx) => `Search for "${String(ctx.query)}"`,
        }),
      ],
      [],
      { blockType: "heading", readOnly: true, query: "word" },
    );

    expect(tree).toMatchObject([
      { type: "command", label: "Heading", checked: true, disabled: true },
      { type: "command", label: 'Search for "word"', checked: undefined },
    ]);
  });
});
