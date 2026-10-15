import { afterEach, describe, expect, it } from "vitest";
import { CommandService } from "../src/service";
import { getPinnedCommands, togglePinnedCommand } from "../src/pinned";
import { clearRecentCommands, recordRecentCommand } from "../src/recents";

const ids = ["test:pin-first", "test:pin-second", "test:recent", "test:alpha", "test:disabled"];

afterEach(() => {
  clearRecentCommands();
  for (const id of ids) {
    if (getPinnedCommands().includes(id)) togglePinnedCommand(id);
  }
});

describe("CommandService ranking", () => {
  it("orders pins, recent commands, then category/name and excludes unavailable commands", () => {
    const service = new CommandService();
    service.register({ id: ids[0]!, name: "B", category: "Z", callback: () => {} });
    service.register({ id: ids[1]!, name: "A", category: "A", callback: () => {} });
    service.register({ id: ids[2]!, name: "Recent", callback: () => {} });
    service.register({ id: ids[3]!, name: "Alpha", category: "A", callback: () => {} });
    service.register({ id: ids[4]!, name: "Unavailable", callback: () => {}, checkCallback: () => false });

    togglePinnedCommand(ids[0]!);
    togglePinnedCommand(ids[1]!);
    recordRecentCommand(ids[2]!);

    expect(service.getRankedCommands("").map(({ command }) => command.id)).toEqual(ids.slice(0, 4));
  });
  it("boosts pinned commands when matching a query", () => {
    const service = new CommandService();
    service.register({ id: "cmd:1", name: "Toggle Theme", callback: () => {} });
    service.register({ id: "cmd:2", name: "Theme Settings", callback: () => {} });
    togglePinnedCommand("cmd:2");

    expect(service.getRankedCommands("Theme")[0]?.command.id).toBe("cmd:2");
    togglePinnedCommand("cmd:2");
  });
});
