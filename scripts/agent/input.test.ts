import { describe, expect, it } from "vitest";
import type { Cdp } from "./cdp";
import { clickAt, drag, hoverAt, MODIFIER_BITS, pressKeys } from "./input";

interface Call {
  method: string;
  params: Record<string, unknown>;
}

function fakeCdp(options: { failOn?: (call: Call, index: number) => boolean } = {}): {
  cdp: Cdp;
  calls: Call[];
} {
  const calls: Call[] = [];
  const cdp = {
    port: 1,
    target: { id: "t", type: "page", url: "http://test", webSocketDebuggerUrl: "ws://test" },
    ws: {} as WebSocket,
    async send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      const call = { method, params };
      calls.push(call);
      if (options.failOn?.(call, calls.length - 1)) {
        throw new Error(`injected failure on ${method}`);
      }
      return {} as T;
    },
    async evaluate<T = unknown>(): Promise<T> {
      return undefined as T;
    },
    on: () => () => undefined,
    consoleTail: () => [],
    clearConsole: () => undefined,
    close: () => undefined,
  } as Cdp;
  return { cdp, calls };
}

describe("agent input helpers", () => {
  it("presses modifier chords with keyDown/keyUp pairs", async () => {
    const { cdp, calls } = fakeCdp();
    await pressKeys(cdp, "Meta+Shift+P");
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      method: "Input.dispatchKeyEvent",
      params: {
        type: "rawKeyDown",
        key: "P",
        code: "KeyP",
        modifiers: MODIFIER_BITS.Meta | MODIFIER_BITS.Shift,
      },
    });
    expect(calls[1]).toMatchObject({
      method: "Input.dispatchKeyEvent",
      params: { type: "keyUp", key: "P", code: "KeyP" },
    });
  });

  it("presses key sequences and named keys", async () => {
    const { cdp, calls } = fakeCdp();
    await pressKeys(cdp, ["Escape", "Enter"]);
    expect(calls.map((call) => [call.params.type, call.params.key])).toEqual([
      ["rawKeyDown", "Escape"],
      ["keyUp", "Escape"],
      ["keyDown", "Enter"],
      ["keyUp", "Enter"],
    ]);
  });

  it("attempts keyUp even when keyDown is followed by a failing cleanup path", async () => {
    const { cdp, calls } = fakeCdp({
      failOn: (call) => call.params.type === "keyUp",
    });
    await expect(pressKeys(cdp, "Escape")).resolves.toBeUndefined();
    expect(calls.filter((c) => c.params.type === "keyUp")).toHaveLength(1);
    const failedDown = fakeCdp({
      failOn: (call) => call.params.type === "keyDown" || call.params.type === "rawKeyDown",
    });
    await expect(pressKeys(failedDown.cdp, "Escape")).rejects.toThrow(/injected failure/);
    expect(failedDown.calls.filter((c) => c.params.type === "keyUp")).toHaveLength(0);
  });

  it("hovers and clicks at absolute coordinates with a pointer release", async () => {
    const { cdp, calls } = fakeCdp();
    await hoverAt(cdp, 12, 34);
    expect(calls[0]).toMatchObject({
      method: "Input.dispatchMouseEvent",
      params: { type: "mouseMoved", x: 12, y: 34, button: "none" },
    });
    calls.length = 0;
    await clickAt(cdp, 50, 60, { button: "right", clickCount: 2 });
    expect(calls.map((call) => call.params.type)).toEqual([
      "mouseMoved",
      "mousePressed",
      "mouseReleased",
    ]);
    expect(calls[1]?.params).toMatchObject({
      button: "right",
      clickCount: 2,
      buttons: 2,
      x: 50,
      y: 60,
    });
    expect(calls[2]?.params).toMatchObject({ buttons: 0 });
  });

  it("drags through interpolated samples and releases the pointer", async () => {
    const { cdp, calls } = fakeCdp();
    await drag(cdp, { x: 10, y: 10 }, { x: 50, y: 30 }, { steps: 4 });
    const moves = calls.filter((call) => call.params.type === "mouseMoved");
    expect(moves).toHaveLength(5);
    expect(moves[0]?.params).toMatchObject({ x: 10, y: 10 });
    expect(moves[4]?.params).toMatchObject({ x: 50, y: 30, buttons: 1 });
    expect(calls.filter((call) => call.params.type === "mousePressed")).toHaveLength(1);
    expect(calls.filter((call) => call.params.type === "mouseReleased")).toHaveLength(1);
    expect(calls.some((call) => call.params.type === "rawKeyDown")).toBe(false);
  });

  it("releases the pointer and sends Escape when a drag fails", async () => {
    let injected = false;
    const { cdp, calls } = fakeCdp({
      failOn: (call) => {
        if (!injected && call.method === "Input.dispatchMouseEvent" && call.params.type === "mouseMoved" && call.params.buttons === 1) {
          injected = true;
          return true;
        }
        return false;
      },
    });
    await expect(
      drag(cdp, { x: 10, y: 10 }, { x: 80, y: 40 }, { steps: 3 }),
    ).rejects.toThrow(/injected failure on Input.dispatchMouseEvent/);
    expect(calls.some((call) => call.params.type === "mouseReleased")).toBe(true);
    expect(
      calls.some(
        (call) =>
          call.method === "Input.dispatchKeyEvent" &&
          call.params.key === "Escape" &&
          call.params.type === "keyUp",
      ),
    ).toBe(true);
  });

  it("does not leave the pointer down when release itself fails", async () => {
    let releaseAttempts = 0;
    const { cdp, calls } = fakeCdp({
      failOn: (call) => {
        if (call.params.type === "mouseReleased") {
          releaseAttempts += 1;
          return releaseAttempts === 1;
        }
        return false;
      },
    });
    await clickAt(cdp, 1, 2);
    expect(releaseAttempts).toBe(2);
    expect(calls.filter((call) => call.params.type === "mouseReleased")).toHaveLength(2);
  });
});
