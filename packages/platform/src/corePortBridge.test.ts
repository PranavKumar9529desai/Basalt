import { describe, expect, it } from "vitest";
import {
  createCorePortBridge,
  type CorePortBridge,
  type CorePortLike,
  type CorePortMessageListener,
} from "./corePortBridge";
import {
  decodeDirectFrame,
  DirectFrameKind,
  encodeDirectError,
  encodeDirectEvent,
  encodeDirectRequest,
  encodeDirectResponse,
} from "./wire/directFrame";

class TestPort implements CorePortLike<Uint8Array> {
  readonly listeners = new Set<CorePortMessageListener>();
  readonly posted: Uint8Array[] = [];
  closed = false;
  onPost?: (frame: Uint8Array) => void;

  on(_event: "message", listener: CorePortMessageListener): void {
    this.listeners.add(listener);
  }

  off(_event: "message", listener: CorePortMessageListener): void {
    this.listeners.delete(listener);
  }

  close(): void {
    this.closed = true;
  }

  start(): void {}

  postMessage(frame: Uint8Array): void {
    this.posted.push(frame);
    this.onPost?.(frame);
  }

  emit(data: unknown): void {
    for (const listener of Array.from(this.listeners)) {
      listener({ data });
    }
  }

  delivered(): Array<{ kind: number; requestId: number; json: unknown }> {
    return this.posted.map((frame) => {
      const decoded = decodeDirectFrame(frame);
      return {
        kind: decoded.kind,
        requestId: decoded.requestId,
        json: decoded.json,
      };
    });
  }
}

const tick = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

function encodeReset(
  coreInstanceId: number,
  vaultEpoch: number,
  reason: string,
): Uint8Array {
  return encodeDirectEvent(coreInstanceId, vaultEpoch, "vault:reset", {
    reason,
  });
}

function encodeError(
  requestId: number,
  coreInstanceId: number,
  vaultEpoch: number,
  code: string,
  message: string,
): Uint8Array {
  return encodeDirectError(
    requestId,
    coreInstanceId,
    vaultEpoch,
    code,
    message,
  );
}

describe("CorePortBridge", () => {
  it("dispatches requests concurrently, posts responses in arrival order, and never blocks event frames", async () => {
    const pending = new Map<number, (frame: Uint8Array) => void>();
    const invoked: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const bridge = createCorePortBridge<Uint8Array>({
      invokeFramed: (frame) => {
        const request = decodeDirectFrame(frame);
        invoked.push(request.requestId);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        return new Promise((resolve) => {
          pending.set(request.requestId, (reply) => {
            inFlight -= 1;
            resolve(reply);
          });
        });
      },
      encodeReset,
      encodeError,
    });
    const port = new TestPort();
    bridge.attachPort(port);

    port.emit(encodeDirectRequest(1, "slow_command", {}, 7, 2));
    port.emit(encodeDirectRequest(2, "plugin_ui_prompt_result", {}, 7, 2));
    expect(invoked).toEqual([1, 2]);
    expect(maxInFlight).toBe(2);

    // The later request finishes first, but its response waits for request 1.
    pending.get(2)!(
      encodeDirectResponse(2, 7, 2, { result: "prompt answered" }),
    );
    await tick();
    expect(port.posted).toHaveLength(0);

    // An event emitted by the still-running first command reaches the
    // renderer immediately, so a reentrant prompt reply can be produced.
    bridge.deliverEventFrame(
      encodeDirectEvent(7, 2, "plugin://ui/prompt", { id: 9 }),
    );
    expect(port.delivered()).toMatchObject([
      {
        kind: DirectFrameKind.Event,
        json: {
          event: "plugin://ui/prompt",
          payload: { id: 9 },
        },
      },
    ]);

    pending.get(1)!(encodeDirectResponse(1, 7, 2, { result: "done" }));
    await tick();
    expect(port.delivered().map((frame) => ({
      kind: frame.kind,
      requestId: frame.requestId,
    }))).toEqual([
      { kind: DirectFrameKind.Event, requestId: 0 },
      { kind: DirectFrameKind.Response, requestId: 1 },
      { kind: DirectFrameKind.Response, requestId: 2 },
    ]);
  });

  it("keeps FIFO order when postMessage reentrantly delivers an event", async () => {
    let bridge: CorePortBridge<Uint8Array> | null = null;
    const port = new TestPort();
    let reentered = false;
    port.onPost = () => {
      if (reentered || !bridge) return;
      reentered = true;
      bridge.deliverEventFrame(
        encodeDirectEvent(3, 4, "plugin://ui/prompt", { id: 11 }),
      );
      bridge.deliverEventFrame(
        encodeDirectEvent(3, 4, "vault::stage", { generation: 1, stage: "ready" }),
      );
    };
    bridge = createCorePortBridge<Uint8Array>({
      invokeFramed: async (frame) => {
        const request = decodeDirectFrame(frame);
        return encodeDirectResponse(request.requestId, 3, 4, { ok: true });
      },
      encodeReset,
      encodeError,
    });
    bridge.attachPort(port);

    port.emit(encodeDirectRequest(5, "get_clock_anchor", {}, 3, 4));
    await tick();

    expect(port.delivered().map((frame) => ({
      kind: frame.kind,
      requestId: frame.requestId,
    }))).toEqual([
      { kind: DirectFrameKind.Response, requestId: 5 },
      { kind: DirectFrameKind.Event, requestId: 0 },
      { kind: DirectFrameKind.Event, requestId: 0 },
    ]);
    expect(port.delivered().map((frame) => frame.json)).toContainEqual({
      event: "plugin://ui/prompt",
      payload: { id: 11 },
    });
  });

  it("drops pending responses from a replaced port and resets response ordering", async () => {
    const pending: Array<(frame: Uint8Array) => void> = [];
    const bridge = createCorePortBridge<Uint8Array>({
      invokeFramed: () =>
        new Promise((resolve) => {
          pending.push(resolve);
        }),
      encodeReset,
      encodeError,
    });
    const first = new TestPort();
    bridge.attachPort(first);
    first.emit(encodeDirectRequest(1, "slow", {}, 2, 1));
    expect(pending).toHaveLength(1);

    const second = new TestPort();
    bridge.attachPort(second);
    expect(first.closed).toBe(true);
    expect(first.listeners.size).toBe(0);

    pending[0]!(encodeDirectResponse(1, 2, 1, { stale: true }));
    await tick();
    expect(first.posted).toHaveLength(0);
    expect(second.posted).toHaveLength(0);

    second.emit(encodeDirectRequest(2, "fresh", {}, 2, 1));
    expect(pending).toHaveLength(2);
    pending[1]!(encodeDirectResponse(2, 2, 1, { fresh: true }));
    await tick();
    expect(second.delivered()).toMatchObject([
      { kind: DirectFrameKind.Response, requestId: 2, json: { fresh: true } },
    ]);
  });

  it("answers a rejected invoke with a coded error and keeps later responses flowing", async () => {
    const bridge = createCorePortBridge<Uint8Array>({
      invokeFramed: async (frame) => {
        const request = decodeDirectFrame(frame);
        if (request.requestId === 1) throw new Error("addon boom");
        return encodeDirectResponse(request.requestId, 6, 2, { ok: true });
      },
      encodeReset,
      encodeError,
      onFrameError: () => {},
    });
    const port = new TestPort();
    bridge.attachPort(port);
    port.emit(encodeDirectRequest(1, "boom", {}, 6, 2));
    port.emit(encodeDirectRequest(2, "ok", {}, 6, 2));
    await tick();
    const delivered = port.delivered();
    expect(delivered).toMatchObject([
      {
        kind: DirectFrameKind.Error,
        requestId: 1,
        json: { code: "internal", message: "addon boom" },
      },
      { kind: DirectFrameKind.Response, requestId: 2, json: { ok: true } },
    ]);
  });

  it("buffers pre-attach events and replays overflow reset then the latest frames", () => {
    const bridge = createCorePortBridge<Uint8Array>({
      invokeFramed: async () => encodeDirectResponse(0, 1, 2, null),
      encodeReset,
      encodeError,
      preAttachLimit: 3,
    });
    for (let i = 1; i <= 5; i += 1) {
      bridge.deliverEventFrame(
        encodeDirectEvent(1, 2, "vault://indexing-progress", { i }),
      );
    }
    const port = new TestPort();
    bridge.attachPort(port);
    const delivered = port.delivered();
    expect(delivered).toHaveLength(4);
    expect(delivered[0]!.json).toEqual({
      event: "vault:reset",
      payload: { reason: "event-overflow" },
    });
    expect(delivered.slice(1).map((frame) => frame.json)).toEqual([
      { event: "vault://indexing-progress", payload: { i: 3 } },
      { event: "vault://indexing-progress", payload: { i: 4 } },
      { event: "vault://indexing-progress", payload: { i: 5 } },
    ]);
  });
});
