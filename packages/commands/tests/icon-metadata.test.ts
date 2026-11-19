import { describe, expect, it } from "vitest";
import COMMANDS from "../src/commands.json";
import { resolveIcon } from "../src/icons";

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
