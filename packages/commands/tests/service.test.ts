import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandService, createCommandService } from "../src/service";
import {
  clearPinnedCommands,
  createPinnedCommandsStore,
  setPinnedCommands,
  setPinnedStorageAdapter,
  togglePinnedCommand,
} from "../src/pinned";
import {
  clearRecentCommands,
  createRecentCommandsStore,
  recordRecentCommand,
  setRecentStorageAdapter,
} from "../src/recents";

const ids = ["test:pin-first", "test:pin-second", "test:recent", "test:alpha", "test:disabled"];

let releasePins: (() => void) | null = null;
let releaseRecents: (() => void) | null = null;

beforeEach(() => {
  releasePins = setPinnedStorageAdapter(createPinnedCommandsStore());
  releaseRecents = setRecentStorageAdapter(createRecentCommandsStore());
});

afterEach(() => {
  clearRecentCommands();
  clearPinnedCommands();
  releasePins?.();
  releaseRecents?.();
  releasePins = null;
  releaseRecents = null;
});

describe("CommandService ranking", () => {
  it("orders pins, recent commands, then numeric/base collation and excludes unavailable commands", () => {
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

  it("keeps exact pinned order, promotes non-pinned recents MRU, deduplicates, and sorts the tail", () => {
    const service = new CommandService();
    const names: Record<string, string> = {
      "test:pin-b": "Zulu",
      "test:pin-a": "Alpha Z",
      "test:recent-old": "Beta",
      "test:recent-new": "Yankee",
      "test:tail-10": "Command 10",
      "test:tail-2": "Command 2",
      "test:tail-base": "Eclair",
      "test:tail-accent": "éclair",
    };
    for (const [id, name] of Object.entries(names)) {
      service.register({ id, name, available: () => true, action: () => {} });
    }
    setPinnedCommands(["test:pin-b", "test:pin-a", "test:pin-b", "missing:id"]);
    recordRecentCommand("test:recent-old");
    recordRecentCommand("test:pin-a");
    recordRecentCommand("test:recent-new");

    const ranked = service.getRankedCommands("");
    expect(ranked.map(({ command }) => command.id)).toEqual([
      "test:pin-b",
      "test:pin-a",
      "test:recent-new",
      "test:recent-old",
      "test:tail-2",
      "test:tail-10",
      "test:tail-base",
      "test:tail-accent",
    ]);
    expect(ranked[0]?.isPinned).toBe(true);
    expect(ranked[2]?.isRecent).toBe(true);
    expect(ranked[1]?.isRecent).toBe(true);
    expect(ranked[4]?.isPinned).toBe(false);
    expect(ranked[4]?.isRecent).toBe(false);
  });

  it("filters unavailable commands and caps the empty-query list at 100", () => {
    const service = new CommandService();
    for (let index = 0; index < 120; index += 1) {
      service.register({
        id: `test:cap-${index}`,
        name: `Command ${index}`,
        available: () => index !== 0,
        action: () => {},
      });
    }
    const ranked = service.getRankedCommands("");
    expect(ranked).toHaveLength(100);
    expect(ranked.map(({ command }) => command.id)).not.toContain("test:cap-0");
    expect(ranked[0]?.command.id).toBe("test:cap-1");
  });

  it("ranks query matches by score only with a name-length tie-break and no pinned/recent bonus", () => {
    const service = new CommandService();
    service.register({ id: "test:exact-short", name: "Theme", available: () => true, action: () => {} });
    service.register({ id: "test:weaker-pinned", name: "Toggle Theme Extra", available: () => true, action: () => {} });
    service.register({ id: "test:same-long", name: "Cmd Long", available: () => true, action: () => {} });
    service.register({ id: "test:same-short", name: "Cmd", available: () => true, action: () => {} });
    service.register({ id: "test:disabled-match", name: "Theme Disabled", available: () => false, action: () => {} });
    setPinnedCommands(["test:weaker-pinned", "test:same-long"]);
    recordRecentCommand("test:weaker-pinned");
    recordRecentCommand("test:same-long");

    const ranked = service.getRankedCommands("Theme");
    expect(ranked.map(({ command }) => command.id)).toEqual([
      "test:exact-short",
      "test:weaker-pinned",
    ]);
    expect(ranked[0]?.isPinned).toBe(false);
    expect(ranked[0]?.isRecent).toBe(false);
    expect(ranked[1]?.isPinned).toBe(true);

    const tied = service.getRankedCommands("cmd");
    expect(tied.map(({ command }) => command.id)).toEqual([
      "test:same-short",
      "test:same-long",
    ]);
    expect(tied[0]?.score).toBeGreaterThan(tied[1]?.score ?? Number.POSITIVE_INFINITY);
  });

  it("caps query results at 100", () => {
    const service = new CommandService();
    for (let index = 0; index < 140; index += 1) {
      service.register({
        id: `test:query-cap-${index}`,
        name: `Alpha ${index}`,
        available: () => true,
        action: () => {},
      });
    }
    expect(service.getRankedCommands("alpha")).toHaveLength(100);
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

describe("createCommandService isolation", () => {
  it("isolates commands, step providers, submenus, and ranking ports per instance", () => {
    const recentsA: string[] = [];
    const recentsB: string[] = [];
    const recordA = vi.fn((id: string) => recentsA.unshift(id));
    const recordB = vi.fn((id: string) => recentsB.unshift(id));
    const hostA = createCommandService({
      getPinned: () => ["cmd:a"],
      getRecents: () => recentsA,
      recordRecent: recordA,
    });
    const hostB = createCommandService({
      getPinned: () => [],
      getRecents: () => recentsB,
      recordRecent: recordB,
    });

    hostA.register({ id: "cmd:a", name: "Alpha", available: () => true, action: () => {} });
    hostA.registerStepProvider("cmd:a", () => ({ id: "step:a", title: "A", loadItems: () => [] }));
    hostA.registerContextSubmenu({ id: "sub:a", label: "Sub A" });

    expect(hostA.hasCommand("cmd:a")).toBe(true);
    expect(hostB.hasCommand("cmd:a")).toBe(false);
    expect(hostB.getPaletteStep("cmd:a")).toBeUndefined();
    expect(hostB.getContextSubmenus()).toEqual([]);

    expect(hostA.execute("cmd:a")).toBe(true);
    expect(recordA).toHaveBeenCalledWith("cmd:a");
    expect(recordB).not.toHaveBeenCalled();

    hostA.dispose();
    expect(hostA.hasCommand("cmd:a")).toBe(false);
    expect(hostA.getContextSubmenus()).toEqual([]);
  });
});
