/**
 * The bridge permission policy, at the pure seam the live bridge binds:
 * the boot opt-out refuses every step, and a `data-agent-confirm` step runs
 * only when the calling tool call explicitly confirmed.
 */
import { describe, expect, it } from "vitest";
import { bridgeAllowDecision, createBridgeAllow } from "./bridge";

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
