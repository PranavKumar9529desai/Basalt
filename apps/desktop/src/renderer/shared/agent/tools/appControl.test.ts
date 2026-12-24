// @vitest-environment jsdom
import { commandService } from "@workspace/commands/pure";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commandExecute, uiState } from "./appControl";

describe("appControl agent tools", () => {
  const registeredIds: string[] = [];

  afterEach(() => {
    for (const id of registeredIds.splice(0)) {
      commandService.unregister(id);
    }
  });

  it("commandExecute throws for unknown command ids", () => {
    expect(() => commandExecute({ id: "missing:cmd" })).toThrow(
      /unknown command "missing:cmd"/,
    );
  });

  it("commandExecute reports unavailable commands without throwing", () => {
    const id = "test:unavailable-agent-cmd";
    registeredIds.push(id);
    commandService.register({
      id,
      name: "Unavailable Test",
      available: () => false,
      action: vi.fn(),
    });
    expect(commandExecute({ id })).toEqual({
      id,
      name: "Unavailable Test",
      category: null,
      available: false,
      executed: false,
      reason: "command unavailable in current context",
    });
  });

  it("commandExecute invokes an available command with args", () => {
    const id = "test:available-agent-cmd";
    registeredIds.push(id);
    const spy = vi.fn();
    commandService.register({
      id,
      name: "Available Test",
      category: "Test",
      available: () => true,
      action: spy,
    });
    expect(commandExecute({ id, args: ["arg1", 42] })).toEqual({
      id,
      name: "Available Test",
      category: "Test",
      available: true,
      executed: true,
    });
    expect(spy).toHaveBeenCalledWith("arg1", 42);
  });

  it("uiState returns compact overlay and dock snapshot", () => {
    const snap = uiState() as Record<string, unknown>;
    expect(snap).toHaveProperty("quickSwitcher");
    expect(snap).toHaveProperty("commandPalette");
    expect(snap).toHaveProperty("settings");
    expect(snap).toHaveProperty("docks");
    expect(snap).toHaveProperty("contextMenuOpen", false);
    expect(snap).toHaveProperty("openDialogCount", 0);
  });
});
