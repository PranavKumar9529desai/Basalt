import { afterEach, describe, expect, it, vi } from "vitest";

import {
  activateWorkspaceRuntime,
  workspaceRuntimeDescriptor,
} from "./runtime";
import {
  createDefaultWorkspaceSnapshot,
  type WorkspaceHydrationResult,
} from "./persistence/hydrate";
import type { WorkspaceSnapshotV4 } from "./persistence/schema";

function customSnapshot(): WorkspaceSnapshotV4 {
  return {
    ...createDefaultWorkspaceSnapshot(),
    vaultTree: { expandedPaths: ["notes", "projects"] },
  };
}

describe("workspace runtime activation", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("exposes descriptor metadata and default/custom snapshot factories", () => {
    expect(workspaceRuntimeDescriptor.id).toBe("workspace");
    expect(workspaceRuntimeDescriptor.name).toBe("workspace");
    expect(workspaceRuntimeDescriptor.activate).toBe(activateWorkspaceRuntime);

    const runtime = activateWorkspaceRuntime();
    expect(runtime.id).toBe("workspace");
    expect(runtime.name).toBe("workspace");
    expect(runtime.getSnapshot()).toEqual(createDefaultWorkspaceSnapshot());
    expect(runtime.controller.getSnapshot()).toBe(runtime.getSnapshot());
    expect(runtime.persistence).toBe(runtime.controller.persistence);
    runtime.dispose();

    const custom = customSnapshot();
    const customRuntime = activateWorkspaceRuntime({
      createDefault: () => custom,
    });
    expect(customRuntime.getSnapshot()).toBe(custom);
    customRuntime.dispose();
  });

  it("hydrates valid, last-known-good, and default snapshots", () => {
    const runtime = activateWorkspaceRuntime();
    const seen: WorkspaceSnapshotV4[] = [];
    const unsubscribe = runtime.subscribe((snapshot) => {
      seen.push(snapshot);
    });

    const valid = customSnapshot();
    const hydrated = runtime.hydrate(valid);
    expect(hydrated.source).toBe("v4");
    expect(hydrated.snapshot).toEqual(valid);
    expect(runtime.getSnapshot()).toEqual(valid);

    const recovered = runtime.hydrate("corrupt", { lastKnownGood: valid });
    expect(recovered.source).toBe("last-known-good");
    expect(recovered.snapshot).toEqual(valid);
    expect(recovered.reasons.length).toBeGreaterThan(0);

    const fallback = runtime.hydrate("still corrupt");
    expect(fallback.source).toBe("default");
    expect(fallback.snapshot).toEqual(createDefaultWorkspaceSnapshot());
    expect(fallback.reasons.length).toBeGreaterThan(0);
    expect(seen).toHaveLength(3);
    expect(seen[0]).toEqual(valid);

    unsubscribe();
    runtime.hydrate("ignored listener", {});
    expect(seen).toHaveLength(3);
    runtime.dispose();
  });

  it("validates replacement snapshots and rejects invalid ones", () => {
    const runtime = activateWorkspaceRuntime();
    const seen: WorkspaceSnapshotV4[] = [];
    runtime.subscribe((snapshot) => seen.push(snapshot));

    expect(runtime.setSnapshot({ version: 4, main: {} })).toBe(false);
    expect(seen).toEqual([]);

    const next = customSnapshot();
    expect(runtime.setSnapshot(next)).toBe(true);
    expect(runtime.getSnapshot()).toBe(next);
    expect(seen).toEqual([next]);

    expect(runtime.setSnapshot({ ...next, version: 9 })).toBe(false);
    expect(runtime.getSnapshot()).toBe(next);
    runtime.dispose();
  });

  it("debounces writes until ready and flushes immediately on demand", async () => {
    vi.useFakeTimers();
    const writes: Array<{ snapshot: WorkspaceSnapshotV4; immediate: boolean }> =
      [];
    const runtime = activateWorkspaceRuntime({
      debounceMs: 25,
      write: (snapshot, options) => {
        writes.push({ snapshot, immediate: options.immediate });
      },
    });
    const next = customSnapshot();
    runtime.setSnapshot(next);

    runtime.schedule();
    await vi.advanceTimersByTimeAsync(100);
    expect(writes).toEqual([]);

    runtime.markLayoutReady();
    runtime.schedule();
    await vi.advanceTimersByTimeAsync(24);
    expect(writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(writes).toEqual([{ snapshot: next, immediate: false }]);

    runtime.schedule();
    expect(await runtime.flush()).toBe("written");
    expect(writes).toEqual([
      { snapshot: next, immediate: false },
      { snapshot: next, immediate: true },
    ]);
    await vi.advanceTimersByTimeAsync(100);
    expect(writes).toHaveLength(2);
    expect(await runtime.flush()).toBe("clean");

    runtime.schedule();
    expect(await runtime.flush({ forceHarvest: true })).toBe("written");
    expect(writes).toHaveLength(3);
    runtime.dispose();
  });

  it("reset cancels pending writes, recreates persistence, and restores defaults", async () => {
    vi.useFakeTimers();
    const writes: WorkspaceSnapshotV4[] = [];
    const runtime = activateWorkspaceRuntime({
      debounceMs: 50,
      write: (snapshot) => {
        writes.push(snapshot);
      },
    });
    const seen: WorkspaceSnapshotV4[] = [];
    runtime.subscribe((snapshot) => seen.push(snapshot));
    runtime.setSnapshot(customSnapshot());
    runtime.markLayoutReady();
    runtime.schedule();

    runtime.reset();
    expect(runtime.getSnapshot()).toEqual(createDefaultWorkspaceSnapshot());
    expect(seen.at(-1)).toEqual(createDefaultWorkspaceSnapshot());
    expect(runtime.persistence.layoutReady).toBe(false);
    expect(runtime.persistence.isScheduled).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(writes).toEqual([]);

    runtime.markLayoutReady();
    runtime.schedule();
    await vi.advanceTimersByTimeAsync(50);
    expect(writes).toEqual([createDefaultWorkspaceSnapshot()]);
    runtime.dispose();
  });

  it("dispose cancels timers, restores defaults, and fences later operations", async () => {
    vi.useFakeTimers();
    const writes: WorkspaceSnapshotV4[] = [];
    const runtime = activateWorkspaceRuntime({
      debounceMs: 10,
      write: (snapshot) => {
        writes.push(snapshot);
      },
    });
    let notifications = 0;
    runtime.subscribe(() => {
      notifications += 1;
    });
    runtime.setSnapshot(customSnapshot());
    runtime.markLayoutReady();
    runtime.schedule();
    expect(notifications).toBe(1);

    runtime.dispose();
    runtime.dispose();
    expect(runtime.getSnapshot()).toEqual(createDefaultWorkspaceSnapshot());
    expect(notifications).toBe(1);
    await vi.advanceTimersByTimeAsync(50);
    expect(writes).toEqual([]);

    runtime.markLayoutReady();
    runtime.schedule();
    expect(runtime.setSnapshot(customSnapshot())).toBe(false);
    const hydrated: WorkspaceHydrationResult = runtime.hydrate(customSnapshot());
    expect(hydrated.source).toBe("default");
    expect(hydrated.reasons).toEqual([]);
    expect(await runtime.flush()).toBe("clean");
    const unsubscribe = runtime.subscribe(() => {
      notifications += 1;
    });
    unsubscribe();
    expect(notifications).toBe(1);
    runtime.reset();
    expect(runtime.getSnapshot()).toEqual(createDefaultWorkspaceSnapshot());
  });
});
