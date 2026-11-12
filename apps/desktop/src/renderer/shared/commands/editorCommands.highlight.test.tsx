/**
 * Highlight palette contract: the right-click submenu, the floating toolbar
 * and the `==` palette all read `HIGHLIGHT_COLORS`, and the submenu rows show
 * the bare color word (the submenu title already says "Highlight").
 */
import { commandService } from "@workspace/commands";
import { describe, expect, it } from "vitest";
import "./editorCommands"; // side-effect: registers the editor commands

describe("highlight color commands", () => {
  it("label context-menu rows with the bare color word, in palette order", () => {
    const labels = commandService
      .getAllCommands()
      .filter((command) => command.id.startsWith("editor:highlight-"))
      .map((command) => command.contextMenu?.label);

    expect(labels).toEqual([
      "Default",
      "Red",
      "Orange",
      "Yellow",
      "Green",
      "Blue",
      "Purple",
    ]);
  });
});
