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
    service.register({ id: ids[0]!, name: "B", category: "Z", available: () => true, action: () => {} });
    service.register({ id: ids[1]!, name: "A", category: "A", available: () => true, action: () => {} });
    service.register({ id: ids[2]!, name: "Recent", available: () => true, action: () => {} });
    service.register({ id: ids[3]!, name: "Alpha", category: "A", available: () => true, action: () => {} });
    service.register({ id: ids[4]!, name: "Unavailable", available: () => false, action: () => {} });

    togglePinnedCommand(ids[0]!);
    togglePinnedCommand(ids[1]!);
    recordRecentCommand(ids[2]!);

    expect(service.getRankedCommands("").map(({ command }) => command.id)).toEqual(ids.slice(0, 4));
  });
  it("boosts pinned commands when matching a query", () => {
    const service = new CommandService();
    service.register({ id: "cmd:1", name: "Toggle Theme", available: () => true, action: () => {} });
    service.register({ id: "cmd:2", name: "Theme Settings", available: () => true, action: () => {} });
    togglePinnedCommand("cmd:2");

    expect(service.getRankedCommands("Theme")[0]?.command.id).toBe("cmd:2");
    togglePinnedCommand("cmd:2");
  });
});

describe("CommandService pure availability and execution", () => {
  it("getAllCommands returns all registered commands while getAvailableCommands filters by availability", () => {
    const service = new CommandService();
    service.register({ id: "cmd:enabled", name: "Enabled", available: () => true, action: () => {} });
    service.register({ id: "cmd:disabled", name: "Disabled", available: () => false, action: () => {} });

    expect(service.getAllCommands().map((c) => c.id)).toEqual(["cmd:enabled", "cmd:disabled"]);
    expect(service.getAvailableCommands().map((c) => c.id)).toEqual(["cmd:enabled"]);
  });

  it("evaluates availability once per execution and never executes when unavailable", () => {
    const service = new CommandService();
    let checks = 0;
    let actions = 0;
    let available = true;

    service.register({
      id: "cmd:pure",
      name: "Pure",
      available: () => {
        checks += 1;
        return available;
      },
      action: () => {
        actions += 1;
      },
    });

    expect(service.execute("cmd:pure")).toBe(true);
    expect(checks).toBe(1);
    expect(actions).toBe(1);

    available = false;
    expect(service.execute("cmd:pure")).toBe(false);
    expect(checks).toBe(2);
    expect(actions).toBe(1);
  });

  it("execute catches synchronous errors and returns false", () => {
    const service = new CommandService();
    service.register({
      id: "cmd:throwing",
      name: "Throwing",
      available: () => true,
      action: () => {
        throw new Error("Boom");
      },
    });

    expect(service.execute("cmd:throwing")).toBe(false);
  });

  it("tracks isRepeatable correctly", () => {
    const service = new CommandService();
    service.register({ id: "cmd:repeat", name: "Repeatable", repeatable: true, available: () => true, action: () => {} });
    service.register({ id: "cmd:nonrepeat", name: "NonRepeatable", available: () => true, action: () => {} });

    expect(service.isRepeatable("cmd:repeat")).toBe(true);
    expect(service.isRepeatable("cmd:nonrepeat")).toBe(false);
    expect(service.isRepeatable("cmd:nonexistent")).toBe(false);
  });
});

describe("CommandService step providers", () => {
  it("resolves registered step providers", () => {
    const service = new CommandService();
    service.register({ id: "test:step", name: "Test Step", available: () => true, action: () => {} });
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

  it("suppresses step providers for unavailable commands", () => {
    const service = new CommandService();
    service.register({
      id: "test:disabled-step",
      name: "Disabled Step",
      available: () => false,
      action: () => {},
    });
    service.registerStepProvider("test:disabled-step", () => ({
      id: "step:1",
      title: "Step 1",
      loadItems: () => [],
    }));
    expect(service.getPaletteStep("test:disabled-step")).toBeUndefined();
  });
});
