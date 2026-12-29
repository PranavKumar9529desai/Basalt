import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openAndAwaitReady } from "./noteOpen";

const { resolveActiveControllerMock, getRegistryMock } = vi.hoisted(() => ({
  resolveActiveControllerMock: vi.fn(),
  getRegistryMock: vi.fn(),
}));

vi.mock("../actions/activeEditor", () => ({
  resolveActiveController: resolveActiveControllerMock,
}));

vi.mock("../../features/editor/runtime", () => ({
  getEditorControllerRegistry: getRegistryMock,
}));

interface FakeController {
  onDocumentReady?: (path: string) => void;
  getCachedDocText: (tabId: string) => string;
}

class FakeRegistry {
  private readonly controllers = new Map<string, FakeController>();
  private readonly listeners = new Set<() => void>();

  register(leafId: string, controller: FakeController): void {
    this.controllers.set(leafId, controller);
    for (const listener of this.listeners) listener();
  }

  get(leafId: string): FakeController | undefined {
    return this.controllers.get(leafId);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  listenerCount(): number {
    return this.listeners.size;
  }
}

describe("openAndAwaitReady", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resolveActiveControllerMock.mockReset();
    getRegistryMock.mockReset();
    resolveActiveControllerMock.mockReturnValue(null);
    getRegistryMock.mockReturnValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves immediately when the tab controller already caches enough text", async () => {
    const registry = new FakeRegistry();
    const originalReady = vi.fn();
    const controller: FakeController = {
      onDocumentReady: originalReady,
      getCachedDocText: (id) => (id === "leaf-1" ? "x".repeat(1024) : ""),
    };
    registry.register("leaf-1", controller);
    getRegistryMock.mockReturnValue(registry);

    await expect(
      openAndAwaitReady(1024, async () => "leaf-1"),
    ).resolves.toBe("leaf-1");
    expect(controller.onDocumentReady).toBe(originalReady);
    expect(registry.listenerCount()).toBe(0);
  });

  it("waits for a lazy-mounted controller registered after openFn returns and fires onDocumentReady", async () => {
    const registry = new FakeRegistry();
    getRegistryMock.mockReturnValue(registry);

    let cached = "";
    const originalReady = vi.fn();
    const controller: FakeController = {
      onDocumentReady: originalReady,
      getCachedDocText: (id) => (id === "leaf-lazy" ? cached : ""),
    };

    const readyPromise = openAndAwaitReady(1024, async () => "leaf-lazy");
    await Promise.resolve();
    expect(registry.listenerCount()).toBe(1);

    // Simulate lazy editor chunk resolving well after a single frame.
    await vi.advanceTimersByTimeAsync(300);
    registry.register("leaf-lazy", controller);
    expect(controller.onDocumentReady).not.toBe(originalReady);

    // First callback with short content leaves readiness pending.
    cached = "x".repeat(256);
    controller.onDocumentReady?.("bench-note-1kb.md");
    expect(originalReady).toHaveBeenCalledTimes(1);
    expect(registry.listenerCount()).toBe(1);

    // Full note loaded triggers immediate resolution and restores callback.
    cached = "x".repeat(1024);
    controller.onDocumentReady?.("bench-note-1kb.md");

    await expect(readyPromise).resolves.toBe("leaf-lazy");
    expect(originalReady).toHaveBeenCalledTimes(2);
    expect(controller.onDocumentReady).toBe(originalReady);
    expect(registry.listenerCount()).toBe(0);
  });

  it("restores both an outgoing active controller and the newly registered tab controller", async () => {
    const registry = new FakeRegistry();
    getRegistryMock.mockReturnValue(registry);

    const oldReady = vi.fn();
    const oldController: FakeController = {
      onDocumentReady: oldReady,
      getCachedDocText: () => "",
    };
    resolveActiveControllerMock.mockReturnValue(oldController);

    let cached = "";
    const newReady = vi.fn();
    const newController: FakeController = {
      onDocumentReady: newReady,
      getCachedDocText: (id) => (id === "leaf-new" ? cached : ""),
    };

    const readyPromise = openAndAwaitReady(1024, async () => "leaf-new");
    await Promise.resolve();
    expect(oldController.onDocumentReady).not.toBe(oldReady);

    registry.register("leaf-new", newController);
    cached = "x".repeat(1024);
    newController.onDocumentReady?.("bench-note-1kb.md");

    await expect(readyPromise).resolves.toBe("leaf-new");
    expect(oldController.onDocumentReady).toBe(oldReady);
    expect(newController.onDocumentReady).toBe(newReady);
    expect(registry.listenerCount()).toBe(0);
  });

  it("resolves via fallback polling when no registry is installed", async () => {
    let controller: FakeController | null = null;
    let cached = "";
    const originalReady = vi.fn();
    resolveActiveControllerMock.mockImplementation(() => controller);

    const readyPromise = openAndAwaitReady(1024, async () => "leaf-poll");
    await vi.advanceTimersByTimeAsync(100);
    controller = {
      onDocumentReady: originalReady,
      getCachedDocText: (id) => (id === "leaf-poll" ? cached : ""),
    };
    cached = "x".repeat(1024);

    await vi.advanceTimersByTimeAsync(50);
    await expect(readyPromise).resolves.toBe("leaf-poll");
    expect(controller.onDocumentReady).toBe(originalReady);
  });

  it("rejects with the original timeout error and cleans up listeners and callbacks", async () => {
    const registry = new FakeRegistry();
    getRegistryMock.mockReturnValue(registry);

    const originalReady = vi.fn();
    const controller: FakeController = {
      onDocumentReady: originalReady,
      getCachedDocText: () => "",
    };
    registry.register("leaf-timeout", controller);

    const readyPromise = openAndAwaitReady(1024, async () => "leaf-timeout");
    const assertion = expect(readyPromise).rejects.toThrow(
      "editor did not load 1024B note in time",
    );

    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
    expect(controller.onDocumentReady).toBe(originalReady);
    expect(registry.listenerCount()).toBe(0);
  });
});
