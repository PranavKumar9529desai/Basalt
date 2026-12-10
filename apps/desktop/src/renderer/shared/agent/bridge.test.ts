/**
 * The bridge permission policy, at the pure seam the live bridge binds:
 * the boot opt-out refuses every step, and a `data-agent-confirm` step runs
 * only when the calling tool call explicitly confirmed.
 */
import { describe, expect, it } from "vitest";
import {
  bridgeAllowDecision,
  clampUiActResult,
  createBridgeAllow,
  MAX_UI_ACT_STEPS,
  serializeUiAct,
  uiAct,
} from "./bridge";

const plainStep = { confirm: undefined };
const confirmStep = { confirm: "Deletes the project and all its files" };

describe("bridgeAllowDecision", () => {
  it("refuses every step when mutate is off (boot opt-out)", () => {
    expect(
      bridgeAllowDecision({ mutate: false, confirmed: false }, plainStep),
    ).toBe(false);
    expect(
      bridgeAllowDecision({ mutate: false, confirmed: true }, plainStep),
    ).toBe(false);
    expect(
      bridgeAllowDecision({ mutate: false, confirmed: true }, confirmStep),
    ).toBe(false);
  });

  it("refuses a confirm-marked step unless the call confirmed", () => {
    expect(
      bridgeAllowDecision({ mutate: true, confirmed: false }, confirmStep),
    ).toBe(false);
    expect(
      bridgeAllowDecision({ mutate: true, confirmed: true }, confirmStep),
    ).toBe(true);
  });

  it("allows an unmarked step when mutate is on, confirmed or not", () => {
    expect(
      bridgeAllowDecision({ mutate: true, confirmed: false }, plainStep),
    ).toBe(true);
    expect(
      bridgeAllowDecision({ mutate: true, confirmed: true }, plainStep),
    ).toBe(true);
    expect(bridgeAllowDecision({ mutate: true, confirmed: false }, {})).toBe(
      true,
    );
  });
});

describe("createBridgeAllow", () => {
  it("re-reads live state per step, so one call's confirm does not leak", () => {
    const state = { mutate: true, confirmed: false };
    const allow = createBridgeAllow(() => state);

    expect(allow(confirmStep)).toBe(false);
    state.confirmed = true;
    expect(allow(confirmStep)).toBe(true);
    state.confirmed = false;
    state.mutate = false;
    expect(allow(plainStep)).toBe(false);
  });
});

describe("serializeUiAct", () => {
  it("runs queued tasks one at a time in FIFO order", async () => {
    const order: string[] = [];
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const first = serializeUiAct(async () => {
      order.push("first-start");
      await gate;
      order.push("first-end");
      return 1;
    });
    const second = serializeUiAct(async () => {
      order.push("second-start");
      return 2;
    });

    await Promise.resolve();
    expect(order).toEqual(["first-start"]);
    release?.();
    await expect(first).resolves.toBe(1);
    await expect(second).resolves.toBe(2);
    expect(order).toEqual(["first-start", "first-end", "second-start"]);
  });

  it("keeps the queue moving after a failed task", async () => {
    const failing = serializeUiAct(async () => {
      throw new Error("boom");
    });
    const next = serializeUiAct(async () => "after");

    await expect(failing).rejects.toThrow("boom");
    await expect(next).resolves.toBe("after");
  });
});

describe("uiAct step cap", () => {
  it("rejects more than the step budget before touching the bridge", async () => {
    const steps = Array.from({ length: MAX_UI_ACT_STEPS + 1 }, (_, i) => ({
      ref: `c${i}`,
      action: "press",
    }));
    await expect(uiAct({ steps })).rejects.toThrow(
      `ui_act accepts at most ${MAX_UI_ACT_STEPS} steps`,
    );
  });
});

describe("clampUiActResult", () => {
  it("caps step and appeared rows at the list budget", () => {
    const steps = Array.from({ length: 80 }, (_, i) => ({ step: i }));
    const appeared = Array.from({ length: 80 }, (_, i) => ({
      ref: `c${i}`,
      component: "button",
      actions: [],
    }));
    const clamped = clampUiActResult({ ok: true, steps, appeared });
    expect(clamped.steps).toHaveLength(50);
    expect(clamped.appeared).toHaveLength(50);
  });

  it("bounds long string values at the text budget", () => {
    const clamped = clampUiActResult({
      ok: true,
      values: { note: "x".repeat(20_000), short: "ok" },
    });
    expect(clamped.values?.short).toBe("ok");
    const note = clamped.values?.note;
    expect(typeof note).toBe("string");
    expect((note as string).length).toBeLessThan(20_000);
    expect(note as string).toContain("[truncated:");
  });
});
