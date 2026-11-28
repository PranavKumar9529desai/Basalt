import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import COMMANDS from "../src/commands.json";
import { resolveIcon } from "@workspace/ui/components/icons";
import { defineCommand, type CommandId } from "../src/declaration";
import { CommandService } from "../src/service";

/**
 * Pins the commands.json ↔ glyph-registry name link. `resolveIcon` now maps
 * into Basalt's own glyph set (with legacy Tabler aliases), so a name added to
 * commands.json without a resolver entry would silently render an icon-less
 * palette row.
 */
describe("command icon metadata", () => {
  it("every commands.json icon name resolves to a custom glyph", () => {
    const icons = [
      ...new Set(COMMANDS.map((c) => c.icon).filter((n): n is string => !!n)),
    ];
    expect(icons.length).toBeGreaterThan(0);
    for (const name of icons) {
      expect(
        resolveIcon(name),
        `missing glyph resolver entry for "${name}" (add it to packages/ui glyphs)`,
      ).toBeDefined();
    }
  });

  it("applies metadata icons to commands registered without a React node", () => {
    const service = new CommandService();
    const id = "editor:cut";
    service.register({
      id,
      name: "Cut",
      category: "Editor",
      available: () => true,
      action: () => {},
    });
    const registered = service
      .getRankedCommands("")
      .find(({ command }) => command.id === id)?.command;
    expect(registered?.icon).toBeDefined();
  });

  it("renders an icon-less row with its label intact for an unknown plugin icon", () => {
    const service = new CommandService();
    expect(() =>
      defineCommand(
        {
          id: "plugin:unknown-icon" as CommandId,
          name: "Plugin action",
          category: "Plugins",
          icon: "IconThatDoesNotExist",
          available: () => true,
          action: () => {},
        },
        {
          service,
          keybindings: { register: () => ({ dispose: () => {} }) },
        },
      ),
    ).not.toThrow();
    const row = service
      .getRankedCommands("Plugin action")
      .find(({ command }) => command.id === "plugin:unknown-icon")?.command;
    expect(row?.name).toBe("Plugin action");
    expect(row?.icon).toBeUndefined();
  });

  it("gives the close actions distinct glyphs instead of one repeated X", () => {
    const closeIds = [
      "modal:close",
      "tabs:close-active",
      "tabs:close-others",
      "tabs:close-right",
      "pane:close",
    ];
    const icons = closeIds.map(
      (id) => COMMANDS.find((c) => c.id === id)?.icon,
    );
    expect(icons.every(Boolean)).toBe(true);
    expect(new Set(icons).size).toBe(closeIds.length);
  });

  it("uses semantic glyph names, never library component names", () => {
    for (const command of COMMANDS) {
      expect(
        typeof command.icon === "string" && command.icon.startsWith("Icon"),
        `${command.id} still names a library icon: ${command.icon}`,
      ).toBe(false);
    }
  });

  it("keeps third-party icon libraries out of the frontend", () => {
    const sources: string[] = [];
    const scan = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        if (["node_modules", ".git", "dist", "target"].includes(entry)) continue;
        const file = join(dir, entry);
        // Sandboxed example plugin UIs bundle their own dependencies.
        if (file === "apps/plugins/examples" || file === "apps\\plugins\\examples") continue;
        if (statSync(file).isDirectory()) scan(file);
        else if (/\.tsx?$/.test(entry)) sources.push(file);
      }
    };
    scan("apps");
    scan("packages");
    const banned = /(?:@tabler\/icons-react|lucide-react|react-icons|@phosphor-icons)/;
    for (const file of sources) {
      if (file.endsWith("icon-metadata.test.ts")) continue;
      expect(
        banned.test(readFileSync(file, "utf8")),
        `${file} imports a third-party icon library`,
      ).toBe(false);
    }
  });

  it("names every command that used to surface as a raw id in the palette", () => {
    for (const id of [
      "app:open-recent",
      "bookmark:active-file",
      "bookmarks:reload",
    ]) {
      const command = COMMANDS.find((c) => c.id === id);
      expect(command, `missing metadata for "${id}"`).toBeDefined();
      expect(command?.name).not.toBe(id);
      expect(command?.icon).toBeTruthy();
    }
  });
});
