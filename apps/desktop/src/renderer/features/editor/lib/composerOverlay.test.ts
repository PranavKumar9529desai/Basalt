/**
 * Composer overlay store: date arithmetic, highlight movement and resolution.
 * The pixels are verified in the app; the state transitions are domain logic
 * and belong here (testing.md §14.6).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComposerStepRequest } from "@workspace/editor";
import {
  chooseComposerStep,
  closeComposerStep,
  commitComposerStep,
  dismissComposerStep,
  formatIsoDate,
  getComposerStep,
  moveComposerStep,
  parseIsoDate,
  setComposerMonth,
  shiftIsoDate,
  showComposerStep,
} from "./composerOverlay";

interface RectProbe {
  listener: ((rect: DOMRect | null) => void) | null;
  stopped: boolean;
}

function request(
  step: ComposerStepRequest["step"],
  overrides: Partial<ComposerStepRequest> = {},
): { request: ComposerStepRequest; probe: RectProbe } {
  const probe: RectProbe = { listener: null, stopped: false };
  return {
    probe,
    request: {
      sessionId: 1,
      flowId: "task-metadata",
      policy: "eager",
      step,
      anchor: { from: 0, to: 0, assoc: -1 },
      index: 1,
      draft: [],
      observeRect(listener) {
        probe.listener = listener;
        return () => {
          probe.stopped = true;
        };
      },
      ...overrides,
    },
  };
}

const priorityStep = {
  id: "priority",
  title: "Priority",
  surface: "grid" as const,
  options: [
    { id: "highest", label: "Highest", insert: "🔺" },
    { id: "high", label: "High", insert: "⏫" },
    { id: "low", label: "Low", insert: "🔽" },
  ],
};

const calendarStep = {
  id: "due",
  title: "Due date",
  surface: "calendar" as const,
  options: [],
};

afterEach(() => {
  // Reset the module slot between tests.
  const pending = getComposerStep();
  if (pending) closeComposerStep(pending.request.sessionId);
});

describe("ISO date helpers", () => {
  it("round-trips local dates without a UTC shift", () => {
    expect(formatIsoDate(parseIsoDate("2026-11-12"))).toBe("2026-11-12");
  });

  it("crosses month and year boundaries", () => {
    expect(shiftIsoDate("2026-01-31", 1)).toBe("2026-02-01");
    expect(shiftIsoDate("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftIsoDate("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("composer step store", () => {
  it("moves the highlight with wrap-around and commits it", () => {
    const resolve = vi.fn();
    const { request: step } = request(priorityStep);
    showComposerStep(step, resolve);

    moveComposerStep(-1);
    expect(getComposerStep()?.highlight).toBe(2);
    commitComposerStep();
    expect(resolve).toHaveBeenCalledWith("low");
    expect(getComposerStep()).toBeNull();
  });

  it("commits the highlighted calendar day and steps by weeks", () => {
    const resolve = vi.fn();
    const { request: step } = request(calendarStep);
    showComposerStep(step, resolve);
    const start = getComposerStep()!.date;

    moveComposerStep(7);
    expect(getComposerStep()!.date).toBe(shiftIsoDate(start, 7));
    commitComposerStep();
    expect(resolve).toHaveBeenCalledWith(shiftIsoDate(start, 7));
  });

  it("keeps the highlighted day visible when the month changes", () => {
    const { request: step } = request(
      { ...calendarStep, value: "2026-01-31" },
    );
    showComposerStep(step, vi.fn());

    setComposerMonth(new Date(2026, 1, 1));
    // Jan 31 does not exist in February; the highlight clamps to its last day
    // so Enter can never commit an invisible date.
    expect(getComposerStep()!.date).toBe("2026-02-28");
  });

  it("resolves null on cancel and clears the slot", () => {
    const resolve = vi.fn();
    const { request: step } = request(priorityStep);
    showComposerStep(step, resolve);

    dismissComposerStep();
    expect(resolve).toHaveBeenCalledWith(null);
    expect(getComposerStep()).toBeNull();
  });

  it("publishes anchor rects and stops observing when the step ends", () => {
    const { request: step, probe } = request(priorityStep);
    showComposerStep(step, vi.fn());
    expect(probe.listener).not.toBeNull();

    probe.listener?.(new DOMRect(10, 20, 0, 0));
    expect(getComposerStep()?.rect).toEqual(new DOMRect(10, 20, 0, 0));

    // A step arriving while the old one is open must tear the old probe down.
    const next = request(priorityStep);
    showComposerStep(next.request, vi.fn());
    expect(probe.stopped).toBe(true);
  });

  it("ignores a close for another session", () => {
    const { request: step } = request(priorityStep);
    showComposerStep(step, vi.fn());

    closeComposerStep(99);
    expect(getComposerStep()).not.toBeNull();
    closeComposerStep(1);
    expect(getComposerStep()).toBeNull();
  });

  it("keeps the picked row and the keyboard target across a step republish", () => {
    const resolve = vi.fn();
    const { request: step } = request({
      ...priorityStep,
      surface: "swatches",
      options: [
        { id: "default", label: "Default", insert: "" },
        { id: "red", label: "Red", insert: "🔴" },
        { id: "green", label: "Green", insert: "🟢" },
      ],
      value: "default",
    });
    showComposerStep(step, resolve);

    // Simulate the editor republishing the same step with the new value.
    const republished = { ...step, step: { ...step.step, value: "green" } };
    showComposerStep(republished, resolve);
    expect(getComposerStep()?.highlight).toBe(0);

    moveComposerStep(2);
    chooseComposerStep("green");
    expect(resolve).toHaveBeenCalledWith("green");
    showComposerStep(republished, resolve);
    expect(getComposerStep()?.highlight).toBe(2);
    expect(getComposerStep()?.request.step.value).toBe("green");
  });

  it("resolves before the next step replaces the slot", () => {
    const seen: string[] = [];
    const { request: step } = request(priorityStep);
    showComposerStep(step, (value) => {
      seen.push(String(value));
      // Simulate the editor publishing the next step synchronously.
      const next = request({ ...priorityStep, id: "recurrence" });
      showComposerStep(next.request, vi.fn());
    });

    chooseComposerStep("high");
    expect(seen).toEqual(["high"]);
    expect(getComposerStep()?.request.step.id).toBe("recurrence");
  });
});
