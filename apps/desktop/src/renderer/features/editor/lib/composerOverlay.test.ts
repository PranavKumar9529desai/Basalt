/**
 * Composer overlay store: date arithmetic, highlight movement and resolution.
 * The pixels are verified in the app; the state transitions are domain logic
 * and belong here (testing.md §14.6).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposerStepRequest } from "@workspace/editor";
import { tableSizeOptions } from "@workspace/editor/insert";
import {
  chooseComposerStep,
  closeComposerStep,
  createComposerOverlayStore,
  installComposerOverlayStore,
  commitComposerStep,
  dismissComposerStep,
  formatIsoDate,
  getComposerStep,
  handleComposerStepKey,
  hoverComposerStep,
  moveComposerStep,
  parseIsoDate,
  setComposerMonth,
  shiftIsoDate,
  showComposerStep,
  subscribeComposerStep,
} from "./composerOverlay";
import { mountPromptGrid } from "../components/promptGrid";
import { createComposerGrid } from "./composerGrid";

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

const key = (name: string): KeyboardEvent =>
  new KeyboardEvent("keydown", { key: name, cancelable: true });

const priorityStep = {
  id: "priority",
  title: "Priority",
  surface: "list" as const,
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

beforeEach(() => {
  installComposerOverlayStore(createComposerOverlayStore());
});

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

  it("routes calendar arrows by day/week and commits with Tab", () => {
    const resolve = vi.fn();
    const { request: step } = request(calendarStep);
    showComposerStep(step, resolve);
    const start = getComposerStep()!.date;

    expect(handleComposerStepKey(key("ArrowRight"))).toBe(true);
    expect(getComposerStep()!.date).toBe(shiftIsoDate(start, 1));
    expect(handleComposerStepKey(key("ArrowDown"))).toBe(true);
    expect(getComposerStep()!.date).toBe(shiftIsoDate(start, 8));
    expect(handleComposerStepKey(key("Tab"))).toBe(true);
    expect(resolve).toHaveBeenCalledWith(shiftIsoDate(start, 8));
    expect(handleComposerStepKey(key("Enter"))).toBe(false);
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

  it("starts a new step at the first row after a pick", () => {
    const first = request(priorityStep);
    showComposerStep(first.request, vi.fn());
    moveComposerStep(2);
    chooseComposerStep("low");

    // The next step is a different step id; the picked row must not carry.
    const next = request({ ...priorityStep, id: "recurrence" });
    showComposerStep(next.request, vi.fn());
    expect(getComposerStep()?.highlight).toBe(0);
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

    // A step arriving while the old one is open must tear the old probe down
    // and keep the prior rect until the new anchor measures.
    const next = request(priorityStep);
    showComposerStep(next.request, vi.fn());
    expect(probe.stopped).toBe(true);
    expect(getComposerStep()?.rect).toEqual(new DOMRect(10, 20, 0, 0));
  });

  it("keeps the overlay mounted across a synchronous next-step handoff", () => {
    const seen: Array<string | null> = [];
    let next = request({ ...priorityStep, id: "recurrence" });
    const resolve = vi.fn((value: string | null) => {
      seen.push(String(value));
      showComposerStep(next.request, vi.fn());
    });
    const { request: step, probe } = request(priorityStep);
    showComposerStep(step, resolve);
    probe.listener?.(new DOMRect(30, 40, 0, 0));
    const listener = vi.fn(() => {
      const current = getComposerStep();
      seen.push(current ? current.request.step.id : null);
    });
    const unsubscribe = subscribeComposerStep(listener);
    try {
      chooseComposerStep("high");
    } finally {
      unsubscribe();
    }
    expect(resolve).toHaveBeenCalledWith("high");
    expect(getComposerStep()?.request.step.id).toBe("recurrence");
    expect(getComposerStep()?.rect).toEqual(new DOMRect(30, 40, 0, 0));
    expect(seen).toEqual(["high", "recurrence"]);
  });

  it("ignores a close for another session", () => {
    const { request: step } = request(priorityStep);
    showComposerStep(step, vi.fn());

    closeComposerStep(99);
    expect(getComposerStep()).not.toBeNull();
    closeComposerStep(1);
    expect(getComposerStep()).toBeNull();
  });

  it("updates a republished step in place, keeping the keyboard target", () => {
    const { request: step } = request(priorityStep);
    showComposerStep(step, vi.fn());
    moveComposerStep(2);
    expect(getComposerStep()?.highlight).toBe(2);

    // The editor republishes the same step (data refresh): no unmount, the
    // keyboard target stays where the user left it.
    const republished = { ...step, step: { ...step.step, value: "low" } };
    showComposerStep(republished, vi.fn());
    expect(getComposerStep()?.highlight).toBe(2);
    expect(getComposerStep()?.request.step.value).toBe("low");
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

describe("grid steps (insert prompt host)", () => {
  const gridStep = {
    id: "insert-prompt",
    title: "Insert table",
    surface: "grid" as const,
    options: tableSizeOptions().map((option) => ({
      id: option.id,
      label: option.label,
      insert: option.id,
    })),
    value: "3x3",
    gridColumns: 8,
  };

  afterEach(() => {
    while (getComposerStep()) dismissComposerStep();
  });

  const selectedId = () =>
    getComposerStep()!.request.step.options[getComposerStep()!.highlight]?.id;

  it("starts on the step's default value", () => {
    showComposerStep(request(gridStep).request, vi.fn());
    expect(selectedId()).toBe("3x3");
  });

  it("moves in two dimensions without wrapping past the grid edge", () => {
    showComposerStep(request(gridStep).request, vi.fn());
    moveComposerStep(8); // down one row: same column, next row
    expect(selectedId()).toBe("3x4");
    moveComposerStep(-8);
    expect(selectedId()).toBe("3x3");
    moveComposerStep(1);
    expect(selectedId()).toBe("4x3");
  });

  it("clamps a vertical move at the grid edge instead of wrapping", () => {
    showComposerStep(request(gridStep).request, vi.fn());
    for (let i = 0; i < 20; i++) moveComposerStep(8);
    expect(selectedId()).toBe("3x10");
  });

  it("hovers without committing and commits the hovered cell on Enter", () => {
    const resolve = vi.fn();
    showComposerStep(request(gridStep).request, resolve);
    hoverComposerStep(10);
    expect(resolve).not.toHaveBeenCalled();
    expect(getComposerStep()!.highlight).toBe(10);
    const expected = selectedId();
    commitComposerStep();
    expect(resolve).toHaveBeenCalledWith(expected);
  });

  it("resolves a clicked cell with its id and clears the slot", () => {
    const resolve = vi.fn();
    showComposerStep(request(gridStep).request, resolve);
    chooseComposerStep("2x4");
    expect(resolve).toHaveBeenCalledWith("2x4");
    expect(getComposerStep()).toBeNull();
  });

  it("routes overlay arrows and Enter to the grid", () => {
    const resolve = vi.fn();
    showComposerStep(request(gridStep).request, resolve);
    expect(handleComposerStepKey(key("ArrowRight"))).toBe(true);
    expect(selectedId()).toBe("4x3");
    expect(handleComposerStepKey(key("ArrowDown"))).toBe(true);
    expect(selectedId()).toBe("4x4");
    expect(handleComposerStepKey(key("Enter"))).toBe(true);
    expect(resolve).toHaveBeenCalledWith("4x4");
    expect(handleComposerStepKey(key("ArrowDown"))).toBe(false);
  });

  it("commits the highlighted grid cell with Tab", () => {
    const resolve = vi.fn();
    showComposerStep(request(gridStep).request, resolve);
    expect(handleComposerStepKey(key("Tab"))).toBe(true);
    expect(resolve).toHaveBeenCalledWith("3x3");
  });

  it("does not commit the grid on Space", () => {
    const resolve = vi.fn();
    showComposerStep(request(gridStep).request, resolve);
    expect(handleComposerStepKey(key(" "))).toBe(false);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("does not publish when hovering the highlighted cell again", () => {
    showComposerStep(request(gridStep).request, vi.fn());
    const listener = vi.fn();
    const unsubscribe = subscribeComposerStep(listener);
    try {
      expect(getComposerStep()!.highlight).toBe(18);
      hoverComposerStep(18);
      expect(listener).not.toHaveBeenCalled();
      hoverComposerStep(19);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
    }
  });
});

describe("shared prompt grid", () => {
  const options = tableSizeOptions();
  const cells = (element: HTMLElement) =>
    [...element.querySelectorAll<HTMLElement>(".prompt-grid-cell")];

  it("renders the selected rectangle and live dimension label", () => {
    const grid = createComposerGrid({
      options,
      columns: 8,
      value: "3x3",
      onPick: vi.fn(),
    });
    const mounted = mountPromptGrid({ title: "Insert table", grid });
    const rendered = cells(mounted.element);
    expect(rendered).toHaveLength(80);
    expect(mounted.element.querySelector(".prompt-grid-dimension")?.textContent).toBe(
      "3 x 3",
    );
    expect(rendered.filter((cell) => cell.dataset.selected === "true")).toHaveLength(
      9,
    );
    expect(
      rendered.find((cell) => cell.dataset.active === "true")?.getAttribute("aria-label"),
    ).toBe("3 x 3");
  });

  it("follows pointer hover, picks on click, and handles local keys", () => {
    const onPick = vi.fn();
    const onHighlight = vi.fn();
    const grid = createComposerGrid({
      options,
      columns: 8,
      value: "3x3",
      onPick,
      onHighlight,
    });
    const mounted = mountPromptGrid({ title: "Insert table", grid });
    const rendered = cells(mounted.element);
    rendered[25]!.dispatchEvent(new Event("pointerenter"));
    expect(grid.getHighlight()).toBe(25);
    expect(
      rendered.find((cell) => cell.dataset.active === "true")?.getAttribute("aria-label"),
    ).toBe("2 x 4");
    expect(rendered.filter((cell) => cell.dataset.selected === "true")).toHaveLength(
      8,
    );
    expect(onHighlight).toHaveBeenLastCalledWith(25);

    const right = key("ArrowRight");
    mounted.listbox.dispatchEvent(right);
    expect(right.defaultPrevented).toBe(true);
    expect(grid.getHighlight()).toBe(26);

    const enter = key("Enter");
    mounted.listbox.dispatchEvent(enter);
    expect(onPick).toHaveBeenCalledWith("3x4");

    rendered[25]!.click();
    expect(onPick).toHaveBeenLastCalledWith("2x4");
    grid.setHighlight(-4);
    expect(grid.getHighlight()).toBe(0);
    grid.setHighlight(999);
    expect(grid.getHighlight()).toBe(79);
    mounted.destroy();
  });
});
