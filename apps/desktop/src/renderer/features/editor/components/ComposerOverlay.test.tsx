/**
 * The composer overlay's lifecycle across steps: a pick must hand off to the
 * next step, and the popover's own dismissal requests must not cancel it.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService } from "@workspace/keybindings/pure";
import { KeybindingProvider } from "@workspace/keybindings/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ComposerStepRequest } from "@workspace/editor";
import {
  closeComposerStep,
  getComposerStep,
  showComposerStep,
} from "../lib/composerOverlay";
import { ComposerOverlay } from "./ComposerOverlay";

const keybindingService = createKeybindingService({
  commands: createCommandService(),
});

function renderComposerOverlay() {
  return render(
    <KeybindingProvider service={keybindingService}>
      <ComposerOverlay />
    </KeybindingProvider>,
  );
}

const calendarStep = {
  id: "due",
  title: "Due date",
  surface: "calendar" as const,
  options: [],
  // Pin the shown month: without a value the calendar opens on today, and the
  // day cell this test clicks would only exist in December 2026.
  value: "2026-12-18",
};

const priorityStep = {
  id: "priority",
  title: "Priority",
  surface: "list" as const,
  options: [
    { id: "highest", label: "Highest", insert: "🔺" },
    { id: "high", label: "High", insert: "⏫" },
  ],
};

const repeatStep = {
  id: "recurrence",
  title: "Repeat",
  surface: "list" as const,
  options: [
    { id: "every-week", label: "Every week", insert: "🔁every week" },
    { id: "none", label: "Does not repeat", insert: "" },
  ],
};

function request(step: ComposerStepRequest["step"]) {
  const probe: { listener: ((rect: DOMRect | null) => void) | null } = {
    listener: null,
  };
  return {
    probe,
    request: {
      sessionId: 1,
      flowId: "task-metadata",
      policy: "eager" as const,
      step,
      anchor: { from: 0, to: 0, assoc: -1 as const },
      index: 1,
      draft: [],
      observeRect(listener: (rect: DOMRect | null) => void) {
        probe.listener = listener;
        return () => {
          probe.listener = null;
        };
      },
    },
  };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  const pending = getComposerStep();
  if (pending) closeComposerStep(pending.request.sessionId);
});

describe("ComposerOverlay step handoff", () => {
  it("keeps the next step open after a calendar pick refocuses the editor", () => {
    const editor = document.createElement("input");
    editor.setAttribute("aria-label", "editor");
    document.body.append(editor);

    const repeat = request(repeatStep);
    const priority = request(priorityStep);
    // What the editor does on each pick: publish the next step, then put
    // focus back on the editor surface.
    const refocusAfter = (
      next: ReturnType<typeof request>,
      resolveNext: (value: string | null) => void,
    ) =>
      (value: string | null) => {
        if (value === null) return;
        act(() => {
          showComposerStep(next.request, resolveNext);
          editor.focus();
        });
      };
    const priorityResolve = refocusAfter(repeat, () => undefined);
    const dateResolve = refocusAfter(priority, priorityResolve);
    const due = request(calendarStep);
    showComposerStep(due.request, dateResolve);
    due.probe.listener?.(new DOMRect(10, 20, 0, 0));

    // The editor owns focus while the palette is open.
    editor.focus();
    renderComposerOverlay();

    const day = document.querySelector('[data-value="2026-12-26"]');
    expect(day).toBeTruthy();
    fireEvent.mouseDown(day!);
    fireEvent.click(day!);

    // The next step's anchor is measured on the following frame.
    act(() => priority.probe.listener?.(new DOMRect(10, 40, 0, 0)));

    // The next step must actually be on screen, not merely recorded: a
    // hidden popover reads as "the palette closed" to the user.
    expect(getComposerStep()?.request.step.id).toBe("priority");
    expect(screen.getByText("Priority")).toBeTruthy();
    expect(screen.getByText("Highest")).toBeTruthy();

    // The second handoff behaves the same: a priority pick opens Repeat.
    fireEvent.click(screen.getByText("High"));
    act(() => repeat.probe.listener?.(new DOMRect(10, 60, 0, 0)));
    expect(getComposerStep()?.request.step.id).toBe("recurrence");
    expect(screen.getByText("Repeat")).toBeTruthy();
    expect(screen.getByText("Every week")).toBeTruthy();
  });

  it("still dismisses on an outside press", () => {
    const due = request(calendarStep);
    showComposerStep(due.request, () => undefined);
    due.probe.listener?.(new DOMRect(10, 20, 0, 0));

    renderComposerOverlay();
    fireEvent.pointerDown(document.body);

    expect(getComposerStep()).toBeNull();
  });

  it("still dismisses when the window loses focus", () => {
    const due = request(calendarStep);
    showComposerStep(due.request, () => undefined);
    due.probe.listener?.(new DOMRect(10, 20, 0, 0));

    renderComposerOverlay();
    fireEvent.blur(window);

    expect(getComposerStep()).toBeNull();
  });

  it("still dismisses on Escape", () => {
    const due = request(calendarStep);
    showComposerStep(due.request, () => undefined);
    due.probe.listener?.(new DOMRect(10, 20, 0, 0));

    renderComposerOverlay();
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });

    expect(getComposerStep()).toBeNull();
  });
});
