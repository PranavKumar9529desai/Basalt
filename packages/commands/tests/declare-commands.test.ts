import { describe, expect, it } from "vitest";
import {
  declareCommands,
  type CommandDeclaration,
  type CommandKeybindingPort,
} from "../src/declaration";
import { CommandService } from "../src/service";
import COMMANDS from "../src/commands.json";

interface LiveBinding {
  key: string;
  command: string;
  when?: string;
}

function makeKeybindingPort(service: CommandService): CommandKeybindingPort & {
  fire(key: string): boolean;
  resolve(key: string): LiveBinding | undefined;
} {
  const live = new Map<string, LiveBinding>();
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

const declared = (
  id: string,
  overrides: Partial<CommandDeclaration> = {},
): CommandDeclaration => ({
  id: id as CommandDeclaration["id"],
  name: id,
  icon: "save",
  available: () => true,
  action: () => {},
  ...overrides,
});

describe("declareCommands", () => {
  it("fails loudly when a manifest command has no declaration", () => {
    const service = new CommandService();
    expect(() =>
      declareCommands([declared("editor:save")], {
        service,
        keybindings: makeKeybindingPort(service),
      }),
    ).toThrow(/manifest-id-without-handler/);
  });

  it("fails loudly when a required default keybinding is omitted", () => {
    const service = new CommandService();
    expect(() =>
      declareCommands(
        [declared("command-palette:open", { icon: "command" })],
        { service, keybindings: makeKeybindingPort(service) },
        {
          manifest: COMMANDS.filter((entry) => entry.id === "command-palette:open"),
          requiredDefaults: { "command-palette:open": "CmdOrCtrl+P" },
        },
      ),
    ).toThrow(/missing-default-keybinding/);
  });

  it("fails loudly when a required default names an undeclared command", () => {
    const service = new CommandService();
    expect(() =>
      declareCommands(
        [declared("editor:save")],
        { service, keybindings: makeKeybindingPort(service) },
        {
          manifest: COMMANDS.filter((entry) => entry.id === "editor:save"),
          requiredDefaults: { "editor:ghost": "CmdOrCtrl+G" },
        },
      ),
    ).toThrow(/required-default-without-declaration/);
  });

  it("fails loudly when a declaration names an unknown icon", () => {
    const service = new CommandService();
    expect(() =>
      declareCommands(
        COMMANDS.map((entry) =>
          declared(entry.id, {
            name: entry.name,
            icon: entry.id === "editor:save" ? "not-a-glyph" : "save",
          }),
        ),
        { service, keybindings: makeKeybindingPort(service) },
      ),
    ).toThrow(/unknown-icon/);
  });

  it("registers every declaration and its default keybinding, then disposes them all", () => {
    const service = new CommandService();
    const keybindings = makeKeybindingPort(service);
    let actions = 0;
    const disposable = declareCommands(
      COMMANDS.map((entry) =>
        declared(entry.id, {
          name: entry.name,
          action: () => {
            actions += 1;
          },
          ...(entry.id === "editor:save"
            ? { defaultKeybinding: "CmdOrCtrl+S", when: "editorFocused" }
            : {}),
        }),
      ),
      { service, keybindings },
    );

    expect(service.getAllCommands()).toHaveLength(COMMANDS.length);
    expect(keybindings.resolve("CmdOrCtrl+S")?.when).toBe("editorFocused");
    expect(keybindings.fire("CmdOrCtrl+S")).toBe(true);
    expect(actions).toBe(1);

    const before = service.getAllCommands().length;
    disposable.dispose();
    expect(service.getAllCommands()).toHaveLength(before - COMMANDS.length);
    expect(keybindings.resolve("CmdOrCtrl+S")).toBeUndefined();
  });
});
