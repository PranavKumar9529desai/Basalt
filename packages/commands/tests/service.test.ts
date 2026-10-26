import { afterEach, describe, expect, it } from "vitest";
import { CommandService } from "../src/service";
import { clearPinnedCommands, togglePinnedCommand } from "../src/pinned";
import { clearRecentCommands, recordRecentCommand } from "../src/recents";

const ids = ["test:pin-first", "test:pin-second", "test:recent", "test:alpha", "test:disabled"];

afterEach(() => {
  clearRecentCommands();
  clearPinnedCommands();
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

describe("CommandService step providers", () => {
  it("resolves registered step providers", () => {
    const service = new CommandService();
    service.register({ id: "test:step", name: "Test Step", callback: () => {} });
    const step = {
      id: "step:1",
      title: "Step 1",
      loadItems: () => [],
    };
    service.registerStepProvider("test:step", () => step);
    expect(service.getPaletteStep("test:step")).toEqual(step);

    service.unregisterStepProvider("test:step");
    expect(service.getPaletteStep("test:step")).toBeUndefined();
  });

  it("suppresses step provider if checkCallback returns false", () => {
    const service = new CommandService();
    service.register({
      id: "test:disabled-step",
      name: "Disabled Step",
      callback: () => {},
      checkCallback: () => false,
    });
    service.registerStepProvider("test:disabled-step", () => ({
      id: "step:1",
      title: "Step 1",
      loadItems: () => [],
    }));
    expect(service.getPaletteStep("test:disabled-step")).toBeUndefined();
  });
});

describe("CommandService dual-phase checkCallback and execution", () => {
  it("getAllCommands returns all registered commands while getAvailableCommands filters by checkCallback", () => {
    const service = new CommandService();
    service.register({ id: "cmd:enabled", name: "Enabled", callback: () => {} });
    service.register({ id: "cmd:disabled", name: "Disabled", callback: () => {}, checkCallback: () => false });

    expect(service.getAllCommands().map((c) => c.id)).toEqual(["cmd:enabled", "cmd:disabled"]);
    expect(service.getAvailableCommands().map((c) => c.id)).toEqual(["cmd:enabled"]);
  });

  it("supports dual-phase checkCallback(checking: boolean)", () => {
    const service = new CommandService();
    let executed = false;
    let available = true;

    service.register({
      id: "cmd:dual",
      name: "Dual Phase",
      checkCallback: (checking) => {
        if (!available) return false;
        if (!checking) {
          executed = true;
        }
        return true;
      },
    });

    expect(service.isAvailable("cmd:dual")).toBe(true);
    expect(executed).toBe(false);

    const ok = service.execute("cmd:dual");
    expect(ok).toBe(true);
    expect(executed).toBe(true);

    // When unavailable:
    available = false;
    executed = false;
    expect(service.isAvailable("cmd:dual")).toBe(false);
    const failed = service.execute("cmd:dual");
    expect(failed).toBe(false);
    expect(executed).toBe(false);
  });

  it("execute catches synchronous errors and returns false", () => {
    const service = new CommandService();
    service.register({
      id: "cmd:throwing",
      name: "Throwing",
      callback: () => {
        throw new Error("Boom");
      },
    });

    expect(service.execute("cmd:throwing")).toBe(false);
  });

  it("tracks isRepeatable correctly", () => {
    const service = new CommandService();
    service.register({ id: "cmd:repeat", name: "Repeatable", repeatable: true, callback: () => {} });
    service.register({ id: "cmd:nonrepeat", name: "NonRepeatable", callback: () => {} });

    expect(service.isRepeatable("cmd:repeat")).toBe(true);
    expect(service.isRepeatable("cmd:nonrepeat")).toBe(false);
    expect(service.isRepeatable("cmd:nonexistent")).toBe(false);
  });
});
