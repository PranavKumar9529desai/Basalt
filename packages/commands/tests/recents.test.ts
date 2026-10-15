import { afterEach, describe, expect, it } from "vitest";
import { clearRecentCommands, getRecentCommands, recordRecentCommand } from "../src/recents";

afterEach(clearRecentCommands);

describe("recent commands", () => {
  it("moves duplicates to the front and retains only the newest twenty", () => {
    for (let index = 0; index < 21; index++) recordRecentCommand(`command-${index}`);
    recordRecentCommand("command-10");

    expect(getRecentCommands()).toHaveLength(20);
    expect(getRecentCommands()[0]).toBe("command-10");
    expect(getRecentCommands()).not.toContain("command-0");
  });
});
