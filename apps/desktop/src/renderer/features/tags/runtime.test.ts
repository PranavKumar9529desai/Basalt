import { describe, expect, it, vi } from "vitest";

import type { TagRecord } from "./types";
import type { TagRecordQueriesPort } from "./lib/tagRecordsController";
import { activateTagsRuntime, tagsRuntimeDescriptor } from "./runtime";

function fakeQueries(): TagRecordQueriesPort {
  return {
    setTagRecord: vi.fn(async (args) => ({
      key: args.key,
      color: args.color ?? null,
      display: args.display ?? null,
      description: args.description ?? null,
      pinned: args.pinned ?? false,
    })),
  };
}

describe("tags runtime activation", () => {
  it("exposes consistent metadata and activates a real record controller", async () => {
    expect(tagsRuntimeDescriptor.id).toBe("tags");
    expect(tagsRuntimeDescriptor.name).toBe("tags");
    expect(tagsRuntimeDescriptor.activate).toBe(activateTagsRuntime);

    const queries = fakeQueries();
    const runtime = activateTagsRuntime({ queries: () => queries });
    expect(runtime.id).toBe("tags");
    expect(runtime.name).toBe("tags");

    const rows: TagRecord[] = [
      { key: "ideas", color: "#ff0000", pinned: true },
    ];
    const fetch = vi.fn(async () => rows);
    let notifications = 0;
    runtime.controller.subscribe(() => {
      notifications += 1;
    });

    await runtime.load(fetch);
    expect(runtime.getSnapshot()).toEqual({ ideas: rows[0] });
    await runtime.load(fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(notifications).toBeGreaterThan(0);

    await runtime.controller.setColor("ideas", "#00ff00");
    expect(queries.setTagRecord).toHaveBeenCalledWith({
      key: "ideas",
      color: "#00ff00",
      display: null,
      description: null,
      pinned: undefined,
    });
    expect(runtime.getSnapshot().ideas?.color).toBe("#00ff00");

    runtime.reset();
    expect(runtime.getSnapshot()).toEqual({});
    await runtime.load(fetch);
    expect(fetch).toHaveBeenCalledTimes(2);
    runtime.dispose();
    runtime.dispose();
    expect(runtime.getSnapshot()).toEqual({});
  });

  it("fences writes and loads after dispose", async () => {
    const queries = fakeQueries();
    const runtime = activateTagsRuntime({ queries: () => queries });
    const fetch = vi.fn(async () => []);
    runtime.dispose();
    await runtime.load(fetch);
    await runtime.controller.setColor("ideas", "#00ff00");
    expect(fetch).not.toHaveBeenCalled();
    expect(queries.setTagRecord).not.toHaveBeenCalled();
  });
});
