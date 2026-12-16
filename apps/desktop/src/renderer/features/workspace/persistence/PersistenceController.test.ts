import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspacePersistenceController } from "./PersistenceController";
import { createDefaultWorkspaceSnapshot } from "./hydrate";

function setup(
  writeImpl: (
    snapshot: ReturnType<typeof createDefaultWorkspaceSnapshot>,
    options: { immediate: boolean },
  ) => Promise<void> | void = () => undefined,
) {
  const capture = vi.fn(() => createDefaultWorkspaceSnapshot());
  const write = vi.fn(writeImpl);
  const controller = new WorkspacePersistenceController({ capture, write });
  return { controller, capture, write };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WorkspacePersistenceController", () => {
  it("suppresses writes until the layout is ready", async () => {
    const { controller, capture, write } = setup(() => undefined);
    controller.schedule();
    expect(controller.isScheduled).toBe(false);
    expect(controller.isDirty).toBe(false);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(write).not.toHaveBeenCalled();
    expect(await controller.flush()).toBe("clean");
    expect(capture).not.toHaveBeenCalled();

    controller.markLayoutReady();
    controller.schedule();
    expect(controller.isScheduled).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("debounces layout writes by 1000ms", async () => {
    const { controller, write } = setup(() => undefined);
    controller.markLayoutReady();
    controller.schedule();

    await vi.advanceTimersByTimeAsync(999);
    expect(write).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(createDefaultWorkspaceSnapshot(), {
      immediate: false,
    });
    expect(controller.isScheduled).toBe(false);
  });

  it("coalesces repeated changes into one trailing write", async () => {
    const { controller, write } = setup(() => undefined);
    controller.markLayoutReady();
    controller.schedule();
    await vi.advanceTimersByTimeAsync(400);
    controller.schedule();
    await vi.advanceTimersByTimeAsync(700);
    controller.schedule();

    await vi.advanceTimersByTimeAsync(999);
    expect(write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("flushes immediately, cancelling the pending debounce", async () => {
    const { controller, write } = setup(() => undefined);
    controller.markLayoutReady();
    controller.schedule();

    expect(await controller.flush()).toBe("written");
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(createDefaultWorkspaceSnapshot(), {
      immediate: true,
    });
    expect(controller.isScheduled).toBe(false);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("flushes clean when nothing changed", async () => {
    const { controller, write } = setup(() => undefined);
    controller.markLayoutReady();
    expect(await controller.flush()).toBe("clean");
    expect(write).not.toHaveBeenCalled();
  });

  it("writes on a clean layout when forceHarvest is set", async () => {
    const { controller, capture, write } = setup(() => undefined);
    controller.markLayoutReady();

    expect(await controller.flush({ forceHarvest: true })).toBe("written");
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(createDefaultWorkspaceSnapshot(), {
      immediate: true,
    });
    expect(capture).toHaveBeenCalledTimes(1);

    // The forced write settles the barrier: plain flushes stay gated.
    expect(await controller.flush()).toBe("clean");
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("keeps the ready gate on forced flushes before hydration commits", async () => {
    const { controller, write } = setup(() => undefined);

    expect(await controller.flush({ forceHarvest: true })).toBe("clean");
    expect(write).not.toHaveBeenCalled();
    expect(controller.isDirty).toBe(false);
  });

  it("marks the layout dirty again when a forced write fails", async () => {
    const error = new Error("disk full");
    const write = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValue(undefined);
    const controller = new WorkspacePersistenceController({
      capture: () => createDefaultWorkspaceSnapshot(),
      write,
    });
    controller.markLayoutReady();

    expect(await controller.flush({ forceHarvest: true })).toBe("failed");
    expect(controller.isDirty).toBe(true);
    expect(controller.lastWriteError).toBe(error);

    expect(await controller.flush()).toBe("written");
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("dispose cancels the timer and blocks later writes", async () => {
    const { controller, write } = setup(() => undefined);
    controller.markLayoutReady();
    controller.schedule();
    controller.dispose();

    expect(controller.isScheduled).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(write).not.toHaveBeenCalled();
    expect(await controller.flush()).toBe("clean");
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps the layout dirty when a write fails and retries on the next flush", async () => {
    const error = new Error("disk full");
    const write = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValue(undefined);
    const controller = new WorkspacePersistenceController({
      capture: () => createDefaultWorkspaceSnapshot(),
      write,
    });
    controller.markLayoutReady();
    controller.schedule();

    expect(await controller.flush()).toBe("failed");
    expect(controller.isDirty).toBe(true);
    expect(controller.lastWriteError).toBe(error);

    expect(await controller.flush()).toBe("written");
    expect(controller.isDirty).toBe(false);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("retries a failed write with backoff without further layout changes", async () => {
    const error = new Error("disk full");
    const write = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockRejectedValueOnce(error)
      .mockResolvedValue(undefined);
    const controller = new WorkspacePersistenceController({
      capture: () => createDefaultWorkspaceSnapshot(),
      write,
    });
    controller.markLayoutReady();
    controller.schedule();

    await vi.advanceTimersByTimeAsync(1_000);
    expect(write).toHaveBeenCalledTimes(1);
    expect(controller.isDirty).toBe(true);

    await vi.advanceTimersByTimeAsync(999);
    expect(write).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenCalledTimes(2);
    expect(controller.isDirty).toBe(true);

    await vi.advanceTimersByTimeAsync(1_999);
    expect(write).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenCalledTimes(3);
    expect(controller.isDirty).toBe(false);
    expect(controller.lastWriteError).toBeNull();
  });

  it("stops retrying after the bounded number of attempts", async () => {
    const error = new Error("disk full");
    const write = vi.fn(async () => {
      throw error;
    });
    const controller = new WorkspacePersistenceController({
      capture: () => createDefaultWorkspaceSnapshot(),
      write,
    });
    controller.markLayoutReady();
    controller.schedule();

    // Initial failed write plus retries at +1s, +2s, +4s, +8s, +16s.
    await vi.advanceTimersByTimeAsync(1_000 + 1_000 + 2_000 + 4_000 + 8_000 + 16_000);
    expect(write).toHaveBeenCalledTimes(6);
    expect(controller.isDirty).toBe(true);
    expect(controller.lastWriteError).toBe(error);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(write).toHaveBeenCalledTimes(6);
    expect(controller.isDirty).toBe(true);
    controller.dispose();
  });

  it("re-arms retries after exhaustion when flushed manually", async () => {
    let failuresLeft = Number.POSITIVE_INFINITY;
    const write = vi.fn(async () => {
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        throw new Error("disk full");
      }
    });
    const controller = new WorkspacePersistenceController({
      capture: () => createDefaultWorkspaceSnapshot(),
      write,
    });
    controller.markLayoutReady();
    controller.schedule();
    await vi.advanceTimersByTimeAsync(32_000);
    expect(write).toHaveBeenCalledTimes(6);
    expect(controller.isDirty).toBe(true);

    // One more failure on a manual flush, then the re-armed retry succeeds
    // on its own (without the reset, no retry would be scheduled).
    failuresLeft = 1;
    expect(await controller.flush()).toBe("failed");
    expect(write).toHaveBeenCalledTimes(7);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(write).toHaveBeenCalledTimes(8);
    expect(controller.isDirty).toBe(false);
    controller.dispose();
  });

  it("never writes twice for concurrent flushes", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const write = vi.fn(async () => {
      await gate;
    });
    const controller = new WorkspacePersistenceController({
      capture: () => createDefaultWorkspaceSnapshot(),
      write,
    });
    controller.markLayoutReady();
    controller.schedule();

    const first = controller.flush();
    const second = controller.flush();
    release();
    expect(await first).toBe("written");
    expect(await second).toBe("clean");
    expect(write).toHaveBeenCalledTimes(1);
  });
});
