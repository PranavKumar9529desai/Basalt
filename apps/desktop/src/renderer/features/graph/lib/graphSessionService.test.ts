import { describe, expect, it, vi } from "vitest";
import {
  GraphSessionService,
  type GraphSessionTransport,
} from "./graphSessionService";

function mockTransport(
  overrides: Partial<GraphSessionTransport> = {},
): GraphSessionTransport {
  return {
    open: vi.fn(async () => new Uint8Array([1, 2, 3])),
    step: vi.fn(async () => new Uint8Array([4, 5, 6])),
    close: vi.fn(async () => true),
    ...overrides,
  };
}

describe("GraphSessionService", () => {
  it("owns session IDs across open/step/close lifecycle", async () => {
    const transport = mockTransport();
    const service = new GraphSessionService(transport);

    const sessionId = service.createSession("leaf-1");
    expect(service.getSessionId("leaf-1")).toBe(sessionId);
    expect(service.activeSessionCount).toBe(1);

    const opened = await service.open(sessionId, { query: "" });
    expect(opened).toEqual({
      ok: true,
      stale: false,
      value: new Uint8Array([1, 2, 3]),
    });
    expect(transport.open).toHaveBeenCalledWith({ query: "", sessionId });

    const stepped = await service.step(sessionId, { reheat: false });
    expect(stepped).toEqual({
      ok: true,
      stale: false,
      value: new Uint8Array([4, 5, 6]),
    });
    expect(transport.step).toHaveBeenCalledWith({ reheat: false, sessionId });

    expect(await service.close(sessionId)).toBe(true);
    expect(await service.close(sessionId)).toBe(false);
    expect(service.activeSessionCount).toBe(0);
    expect(service.getSessionId("leaf-1")).toBeUndefined();
    expect(transport.close).toHaveBeenCalledTimes(1);
    expect(transport.close).toHaveBeenCalledWith(sessionId);
  });

  it("closes previous session when a leaf is re-registered and rejects stale calls", async () => {
    const transport = mockTransport();
    const service = new GraphSessionService(transport);

    const first = service.createSession("leaf-a");
    const second = service.createSession("leaf-a");

    expect(first).not.toBe(second);
    expect(transport.close).toHaveBeenCalledWith(first);
    expect(service.getSessionId("leaf-a")).toBe(second);

    expect(await service.open(first, {})).toEqual({ ok: false, stale: true });
    expect(await service.step(first, {})).toEqual({ ok: false, stale: true });
  });

  it("fences in-flight open/step results after reset or closeLeaf", async () => {
    let resolveOpen!: (value: Uint8Array) => void;
    const transport = mockTransport({
      open: () =>
        new Promise<Uint8Array>((resolve) => {
          resolveOpen = resolve;
        }),
    });
    const service = new GraphSessionService(transport);
    const sessionId = service.createSession("leaf-1");

    const pending = service.open(sessionId, {});
    await service.closeLeaf("leaf-1");
    resolveOpen(new Uint8Array([9]));

    expect(await pending).toEqual({ ok: false, stale: true });
    expect(service.activeSessionCount).toBe(0);
  });

  it("turns a late transport rejection after reset into a stale result", async () => {
    let rejectOpen!: (error: Error) => void;
    const transport = mockTransport({
      open: () =>
        new Promise<Uint8Array>((_resolve, reject) => {
          rejectOpen = reject;
        }),
    });
    const service = new GraphSessionService(transport);
    const sessionId = service.createSession("leaf-1");
    const pending = service.open(sessionId, {});
    service.reset();
    rejectOpen(new Error("late transport failure"));
    expect(await pending).toEqual({ ok: false, stale: true });
  });

  it("clears sessions and leaf handles on reset and dispose", () => {
    const transport = mockTransport();
    const service = new GraphSessionService(transport);

    const s1 = service.createSession("leaf-1");
    const s2 = service.createSession("leaf-2");
    const handle = {
      startProgression: vi.fn(),
      startRadialProgression: vi.fn(),
    };
    const reg = service.registerLeaf("leaf-1", handle);
    expect(service.getLeafHandle("leaf-1")).toBe(handle);
    expect(service.leafCount).toBe(1);

    service.reset();
    expect(service.activeSessionCount).toBe(0);
    expect(service.leafCount).toBe(0);
    expect(service.getLeafHandle("leaf-1")).toBeUndefined();
    expect(transport.close).toHaveBeenCalledWith(s1);
    expect(transport.close).toHaveBeenCalledWith(s2);
    reg.dispose();

    const s3 = service.createSession("leaf-3");
    service.dispose();
    expect(service.isDisposed).toBe(true);
    expect(transport.close).toHaveBeenCalledWith(s3);
    expect(service.isSessionActive(s3)).toBe(false);
  });
});
