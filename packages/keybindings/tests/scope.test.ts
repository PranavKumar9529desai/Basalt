import { describe, expect, it, vi } from "vitest";
import { Scope, ScopeManager } from "../src/scope";

describe("Scope and ScopeManager hierarchy", () => {
  it("executes handler on local scope and stops propagation", () => {
    const parent = new Scope(null, "parent");
    const parentHandler = vi.fn();
    parent.register("Escape", parentHandler);

    const child = new Scope(parent, "child");
    const childHandler = vi.fn();
    child.register("Escape", childHandler);

    const event = new KeyboardEvent("keydown", { key: "Escape" });
    const handled = child.handleKey(event);

    expect(handled).toBe(true);
    expect(childHandler).toHaveBeenCalledTimes(1);
    expect(parentHandler).not.toHaveBeenCalled();
  });

  it("delegates to parent scope when not handled locally", () => {
    const parent = new Scope(null, "parent");
    const parentHandler = vi.fn();
    parent.register("Ctrl+S", parentHandler);

    const child = new Scope(parent, "child");
    const event = new KeyboardEvent("keydown", { key: "s", ctrlKey: true });
    const handled = child.handleKey(event);

    expect(handled).toBe(true);
    expect(parentHandler).toHaveBeenCalledTimes(1);
  });

  it("does not delegate when child is marked isolate: true", () => {
    const parent = new Scope(null, "parent");
    const parentHandler = vi.fn();
    parent.register("Ctrl+W", parentHandler);

    const child = new Scope(parent, "modal", true); // isolated modal
    const event = new KeyboardEvent("keydown", { key: "w", ctrlKey: true });
    const handled = child.handleKey(event);

    expect(handled).toBe(false);
    expect(parentHandler).not.toHaveBeenCalled();
  });

  it("ScopeManager pushes and pops scopes cleanly", () => {
    const manager = new ScopeManager();
    const rootHandler = vi.fn();
    manager.rootScope.register("Escape", rootHandler);

    const modalScope = manager.pushScope(undefined, "settings-modal");
    const modalHandler = vi.fn();
    modalScope.register("Escape", modalHandler);

    const event = new KeyboardEvent("keydown", { key: "Escape" });
    manager.handleKey(event);

    expect(modalHandler).toHaveBeenCalledTimes(1);
    expect(rootHandler).not.toHaveBeenCalled();

    // Pop modal scope
    manager.popScope(modalScope);
    const event2 = new KeyboardEvent("keydown", { key: "Escape" });
    manager.handleKey(event2);

    expect(rootHandler).toHaveBeenCalledTimes(1);
  });
});
