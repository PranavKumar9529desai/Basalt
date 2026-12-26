import { describe, expect, expectTypeOf, it } from "vitest";
import { defineCommand, type CommandDeclaration, type CommandKeybindingPort } from "../src/declaration";
import { validateCommandDeclarations } from "../src/validation";
import type { CommandMetadata } from "../src/types";
import {
  COMMAND_IDS,
  isCommandId,
  type CommandId,
} from "../src/command-ids.generated";
import COMMANDS from "../src/commands.json";
import { buildContextMenuTree } from "../src/menu";
import { CommandService } from "../src/service";

interface TestBinding {
  key: string;
  command: string;
  when?: string;
}

function makeKeybindingPort(service: CommandService): CommandKeybindingPort & {
  fire(key: string): boolean;
  resolve(key: string): TestBinding | undefined;
} {
  const live = new Map<string, TestBinding>();
  return {
    register(binding) {
      live.set(binding.key, binding);
      return { dispose: () => void live.delete(binding.key) };
    },
    resolve(key) {
      return live.get(key);
    },
    fire(key) {
      const binding = live.get(key);
      return binding ? service.execute(binding.command) : false;
    },
  };
}

describe("defineCommand contract", () => {
  it("registers one palette row carrying the declaration's name, category and icon", () => {
    const service = new CommandService();
    defineCommand(
      {
        id: "editor:save" as CommandId,
        name: "Save active file",
        category: "Editor",
        icon: "save",
        available: () => true,
        action: () => {},
      },
      { service, keybindings: makeKeybindingPort(service) },
    );

    const row = service
      .getRankedCommands("")
      .find(({ command }) => command.id === "editor:save")?.command;
    expect(row?.name).toBe("Save active file");
    expect(row?.category).toBe("Editor");
    expect(row?.icon).toBeDefined();
  });

  it("lists without side effects and checks availability exactly once per execution", () => {
    const service = new CommandService();
    let checks = 0;
    let actions = 0;
    let available = true;
    defineCommand(
      {
        id: "editor:copy" as CommandId,
        name: "Copy",
        icon: "copy",
        available: () => {
          checks += 1;
          return available;
        },
        action: () => {
          actions += 1;
        },
      },
      { service, keybindings: makeKeybindingPort(service) },
    );

    expect(service.getRankedCommands("").map(({ command }) => command.id)).toContain(
      "editor:copy",
    );
    expect(actions).toBe(0);
    const beforeListing = checks;

    expect(service.execute("editor:copy")).toBe(true);
    expect(checks).toBe(beforeListing + 1);
    expect(actions).toBe(1);

    available = false;
    expect(service.execute("editor:copy")).toBe(false);
    expect(actions).toBe(1);
  });

  it("fires the declared action once through its default keybinding", () => {
    const service = new CommandService();
    const keybindings = makeKeybindingPort(service);
    let actions = 0;
    defineCommand(
      {
        id: "editor:paste" as CommandId,
        name: "Paste",
        icon: "clipboard",
        defaultKeybinding: "CmdOrCtrl+Shift+V",
        when: "editorFocused",
        available: () => true,
        action: () => {
          actions += 1;
        },
      },
      { service, keybindings },
    );

    expect(keybindings.resolve("CmdOrCtrl+Shift+V")?.when).toBe("editorFocused");
    expect(keybindings.fire("CmdOrCtrl+Shift+V")).toBe(true);
    expect(actions).toBe(1);
  });

  it("disposing removes the palette row, hotkey and context-menu entry", () => {
    const service = new CommandService();
    const keybindings = makeKeybindingPort(service);
    const disposable = defineCommand(
      {
        id: "editor:cut" as CommandId,
        name: "Cut",
        icon: "cut",
        defaultKeybinding: "CmdOrCtrl+Shift+X",
        available: () => true,
        action: () => {},
        contextMenu: { group: "editor" },
      },
      { service, keybindings },
    );

    const hasRow = (): boolean =>
      buildContextMenuTree(service.getAllCommands(), [], {}).some(
        (node) => node.type === "command" && node.command.id === "editor:cut",
      );
    expect(service.hasCommand("editor:cut")).toBe(true);
    expect(keybindings.resolve("CmdOrCtrl+Shift+X")).toBeDefined();
    expect(hasRow()).toBe(true);

    disposable.dispose();
    expect(service.hasCommand("editor:cut")).toBe(false);
    expect(service.getRankedCommands("").map(({ command }) => command.id)).not.toContain(
      "editor:cut",
    );
    expect(keybindings.resolve("CmdOrCtrl+Shift+X")).toBeUndefined();
    expect(hasRow()).toBe(false);
  });

  it("closes the generated id union over the manifest", () => {
    expect(COMMAND_IDS).toEqual([...new Set(COMMANDS.map((entry) => entry.id))]);
    expect(isCommandId("editor:save")).toBe(true);
    expect(isCommandId("editor:never-declared")).toBe(false);
    expectTypeOf<CommandDeclaration["id"]>().toEqualTypeOf<CommandId>();
  });
});

describe("command declaration validation", () => {
  const row = (id: string): CommandMetadata => ({ id, name: id, icon: "save" });
  const declared = (
    id: string,
    overrides: Partial<CommandDeclaration> = {},
  ): CommandDeclaration => ({
    id: id as CommandId,
    name: id,
    icon: "save",
    available: () => true,
    action: () => {},
    ...overrides,
  });

  it("names a manifest id with no handler", () => {
    const diagnostics = validateCommandDeclarations({
      manifest: [row("editor:save")],
      declarations: [],
      keybindings: [],
    });
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: "manifest-id-without-handler",
        id: "editor:save",
      }),
    ]);
  });

  it("names a duplicate manifest entry instead of collapsing it", () => {
    const diagnostics = validateCommandDeclarations({
      manifest: [row("editor:save"), row("editor:save")],
      declarations: [declared("editor:save")],
      keybindings: [],
    });
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: "duplicate-command-id",
        id: "editor:save",
        message: 'Manifest command "editor:save" appears more than once.',
      }),
    ]);
  });

  it("names a handler with no manifest id", () => {
    const diagnostics = validateCommandDeclarations({
      manifest: [],
      declarations: [declared("editor:ghost")],
      keybindings: [],
    });
    expect(diagnostics.map((d) => d.code)).toContain("handler-without-manifest-id");
  });

  it("names an unknown icon", () => {
    const diagnostics = validateCommandDeclarations({
      manifest: [row("editor:save")],
      declarations: [declared("editor:save", { icon: "not-a-glyph" })],
      keybindings: [],
    });
    expect(diagnostics.map((d) => d.code)).toContain("unknown-icon");
  });

  it("names a duplicate declaration", () => {
    const diagnostics = validateCommandDeclarations({
      manifest: [row("editor:save")],
      declarations: [declared("editor:save"), declared("editor:save")],
      keybindings: [],
    });
    expect(diagnostics.map((d) => d.code)).toContain("duplicate-command-id");
  });

  it("names a keybinding targeting an undeclared id and ignores plain actions", () => {
    const diagnostics = validateCommandDeclarations({
      manifest: [row("editor:save")],
      declarations: [declared("editor:save")],
      keybindings: [
        { key: "CmdOrCtrl+S", command: "editor:ghost" },
        { key: "Escape", action: "close-overlay" },
      ],
    });
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: "unknown-keybinding-target",
        id: "editor:ghost",
      }),
    ]);
  });

  it("reports a required default that targets an undeclared command", () => {
    const diagnostics = validateCommandDeclarations({
      manifest: [row("editor:save")],
      declarations: [declared("editor:save")],
      keybindings: [],
      requiredDefaults: { "editor:ghost": "CmdOrCtrl+G" },
    });
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: "required-default-without-declaration",
        id: "editor:ghost",
      }),
    ]);
  });

  it("reports a missing required default keybinding", () => {
    const diagnostics = validateCommandDeclarations({
      manifest: [row("editor:save")],
      declarations: [declared("editor:save")],
      keybindings: [],
      requiredDefaults: { "editor:save": "CmdOrCtrl+S" },
    });
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: "missing-default-keybinding",
        id: "editor:save",
      }),
    ]);
  });

  it("reports no diagnostics for a complete declaration", () => {
    expect(
      validateCommandDeclarations({
        manifest: [row("editor:save")],
        declarations: [declared("editor:save")],
        keybindings: [{ key: "CmdOrCtrl+S", command: "editor:save" }],
      }),
    ).toEqual([]);
  });
});
