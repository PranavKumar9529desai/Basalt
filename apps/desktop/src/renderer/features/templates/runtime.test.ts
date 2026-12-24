import { describe, expect, it, vi } from "vitest";

import {
  activateTemplatesRuntime,
  templatesRuntimeDescriptor,
} from "./runtime";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe("templates runtime activation", () => {
  it("exposes consistent metadata and drives recents and picker state", async () => {
    expect(templatesRuntimeDescriptor.id).toBe("templates");
    expect(templatesRuntimeDescriptor.name).toBe("templates");
    expect(templatesRuntimeDescriptor.activate).toBe(activateTemplatesRuntime);

    const listTemplateNames = vi.fn(async () => [
      "zebra.md",
      "meeting.md",
      "daily.md",
      "alpha.md",
    ]);
    const runtime = activateTemplatesRuntime({ listTemplateNames });
    expect(runtime.id).toBe("templates");
    expect(runtime.name).toBe("templates");
    const { controller } = runtime;
    const listener = vi.fn();
    controller.subscribe(listener);

    controller.recordRecent("daily.md");
    expect(controller.getRecents()).toEqual(["daily.md"]);
    controller.openPicker();
    await flushMicrotasks();
    expect(controller.getPickerSnapshot()).toEqual({
      isOpen: true,
      templates: ["daily.md", "alpha.md", "meeting.md", "zebra.md"],
      isLoading: false,
      error: null,
    });
    expect(listener).toHaveBeenCalled();

    controller.closePicker();
    expect(controller.getPickerSnapshot().isOpen).toBe(false);
    runtime.reset();
    expect(controller.getRecents()).toEqual([]);
    expect(controller.getPickerSnapshot().templates).toEqual([]);
    runtime.dispose();
  });

  it("drops a late picker load after close or reset and fences dispose", async () => {
    const load = deferred<string[]>();
    const listTemplateNames = vi.fn(() => load.promise);
    const runtime = activateTemplatesRuntime({ listTemplateNames });
    const { controller } = runtime;
    controller.openPicker();
    expect(controller.getPickerSnapshot().isLoading).toBe(true);
    controller.closePicker();
    load.resolve(["late.md"]);
    await flushMicrotasks();
    expect(controller.getPickerSnapshot().templates).toEqual([]);

    controller.recordRecent("a.md");
    runtime.dispose();
    runtime.dispose();
    controller.recordRecent("b.md");
    expect(controller.getRecents()).toEqual([]);
    expect(controller.subscribe(() => {})).toBeTypeOf("function");
  });
});
