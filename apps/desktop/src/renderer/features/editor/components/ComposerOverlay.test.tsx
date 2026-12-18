/**
 * The composer overlay's lifecycle across steps: a pick must hand off to the
 * next step, and the popover's own dismissal requests must not cancel it.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposerStepRequest } from "@workspace/editor";
import {
  closeComposerStep,
  getComposerStep,
  showComposerStep,
} from "../lib/composerOverlay";
import { ComposerOverlay } from "./ComposerOverlay";

HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = () => undefined;
Element.prototype.checkVisibility = () => true;

const calendarStep = {
  id: "due",
  title: "Due date",
  surface: "calendar" as const,
  options: [],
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

    const priority = request(priorityStep);
    const priorityResolve = vi.fn();
    const dateResolve = vi.fn((value: string | null) => {
      if (value === null) return;
      // What the editor does on a pick: publish the next step, then put
      // focus back on the editor surface.
      act(() => {
        showComposerStep(priority.request, priorityResolve);
        editor.focus();
      });
    });
    const due = request(calendarStep);
    showComposerStep(due.request, dateResolve);
    due.probe.listener?.(new DOMRect(10, 20, 0, 0));

    // The editor owns focus while the palette is open.
    editor.focus();
    render(<ComposerOverlay />);

    const day = document.querySelector('[data-value="2026-12-26"]');
    expect(day).toBeTruthy();
    fireEvent.mouseDown(day!);
    fireEvent.click(day!);

    // The next step's anchor is measured on the following frame.
    act(() => priority.probe.listener?.(new DOMRect(10, 40, 0, 0)));

    expect(dateResolve).toHaveBeenCalledWith("2026-12-26");
    expect(getComposerStep()?.request.step.id).toBe("priority");
    expect(priorityResolve).not.toHaveBeenCalledWith(null);

    // The next step must actually be on screen, not merely recorded: a
    // hidden popover reads as "the palette closed" to the user.
    const panel = document.querySelector<HTMLElement>(
      "[data-slot='popover-content']",
    );
    expect(panel).toBeTruthy();
    expect(getComputedStyle(panel!).display).not.toBe("none");
    expect(screen.getByText("Highest")).toBeTruthy();
  });

  it("still dismisses on an outside press", () => {
    const due = request(calendarStep);
    const resolve = vi.fn();
    showComposerStep(due.request, resolve);
    due.probe.listener?.(new DOMRect(10, 20, 0, 0));

    render(<ComposerOverlay />);
    fireEvent.pointerDown(document.body);

    expect(resolve).toHaveBeenCalledWith(null);
    expect(getComposerStep()).toBeNull();
  });

  it("still dismisses on Escape", () => {
    const due = request(calendarStep);
    const resolve = vi.fn();
    showComposerStep(due.request, resolve);
    due.probe.listener?.(new DOMRect(10, 20, 0, 0));

    render(<ComposerOverlay />);
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });

    expect(resolve).toHaveBeenCalledWith(null);
    expect(getComposerStep()).toBeNull();
  });
});
