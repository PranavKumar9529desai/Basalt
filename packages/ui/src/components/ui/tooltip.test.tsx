import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  createTooltipController,
} from "./tooltip";

HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = () => undefined;
Element.prototype.checkVisibility = () => true;

function Hint({
  onOpenChange,
  label = "Save",
  hint = "Saved hint",
}: {
  onOpenChange?: (open: boolean) => void;
  label?: string;
  hint?: string;
}) {
  return (
    <Tooltip onOpenChange={onOpenChange}>
      <TooltipTrigger aria-label={label}>{label}</TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

// jsdom never moves focus for Tab and carries no input modality, so the
// vendor's keyboard-focus open needs the Tab keydown driven explicitly.
function focusViaKeyboard(el: HTMLElement) {
  for (let i = 0; i < 2; i++) {
    act(() => el.focus());
    fireEvent.keyDown(el, { key: "Tab" });
    act(() => el.blur());
  }
  act(() => el.focus());
}

function ControlledHint() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger aria-label="Export">Export</TooltipTrigger>
        <TooltipContent>Download as CSV</TooltipContent>
      </Tooltip>
      <output>{open ? "open" : "closed"}</output>
    </>
  );
}

describe("Tooltip", () => {
  it("opens on focus and closes on blur", () => {
    const onOpenChange = vi.fn((open: boolean) => {
      void open;
    });
    render(<Hint onOpenChange={onOpenChange} />);
    const trigger = screen.getByRole("button", { name: "Save" });
    const tip = screen.getByRole("tooltip", { hidden: true });

    focusViaKeyboard(trigger);
    expect(onOpenChange.mock.calls.map((call) => call[0])).toContain(true);
    expect(tip.hidden).toBe(false);

    act(() => trigger.blur());
    expect(onOpenChange.mock.calls.map((call) => call[0])).toContain(false);
  });

  it("closes on Escape and leaves focus on the trigger", () => {
    const onOpenChange = vi.fn((open: boolean) => {
      void open;
    });
    render(<Hint onOpenChange={onOpenChange} />);
    const trigger = screen.getByRole("button", { name: "Save" });
    focusViaKeyboard(trigger);
    expect(onOpenChange.mock.calls.map((call) => call[0])).toContain(true);

    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(onOpenChange.mock.calls.map((call) => call[0])).toContain(false);
    expect(document.activeElement).toBe(trigger);
  });

  it("keeps the rendered button's click handler and accessible name", () => {
    const onClick = vi.fn();
    render(
      <Tooltip>
        <TooltipTrigger
          render={
            <button type="button" aria-label="Save" onClick={onClick} />
          }
        >
          Save icon
        </TooltipTrigger>
        <TooltipContent>Saved hint</TooltipContent>
      </Tooltip>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.textContent).toBe("Save icon");

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("follows the controlled open prop", () => {
    render(<ControlledHint />);
    const trigger = screen.getByRole("button", { name: "Export" });
    expect(screen.getByText("closed")).toBeTruthy();

    focusViaKeyboard(trigger);
    expect(screen.getByText("open")).toBeTruthy();
    expect(screen.getByRole("tooltip", { hidden: true }).hidden).toBe(false);

    act(() => trigger.blur());
    expect(screen.getByText("closed")).toBeTruthy();
  });

  it("does not open while disabled", () => {
    const onOpenChange = vi.fn((open: boolean) => {
      void open;
    });
    render(
      <Tooltip disabled onOpenChange={onOpenChange}>
        <TooltipTrigger aria-label="Edit">Edit</TooltipTrigger>
        <TooltipContent>Nope</TooltipContent>
      </Tooltip>,
    );
    focusViaKeyboard(screen.getByRole("button", { name: "Edit" }));
    expect(onOpenChange.mock.calls.map((call) => call[0])).not.toContain(true);
  });

  it("keeps a render element's own children when the trigger wraps the content", () => {
    render(
      <Tooltip>
        <TooltipTrigger
          render={
            <div role="tab" aria-label="Note tab">
              Note title
            </div>
          }
        >
          <TooltipContent>Note title</TooltipContent>
        </TooltipTrigger>
      </Tooltip>,
    );
    expect(screen.getByRole("tab", { name: "Note tab" }).textContent).toContain(
      "Note title",
    );
  });
  it("forwards open-change details with reason, source and cancel", () => {
    const onOpenChange = vi.fn();
    render(<Hint onOpenChange={onOpenChange} />);
    focusViaKeyboard(screen.getByRole("button", { name: "Save" }));
    expect(onOpenChange.mock.calls.length).toBeGreaterThan(0);
    const details = onOpenChange.mock.calls[0]?.[1] as {
      reason: string;
      source: string;
      cancel: unknown;
    };
    expect(details.reason).toBe("trigger-focus");
    expect(typeof details.source).toBe("string");
    expect(typeof details.cancel).toBe("function");
  });

  it("honours cancel() on a focus open", () => {
    render(
      <Tooltip
        onOpenChange={(_open, details) => {
          if (details.reason === "trigger-focus") details.cancel();
        }}
      >
        <TooltipTrigger aria-label="Save">Save</TooltipTrigger>
        <TooltipContent>Saved hint</TooltipContent>
      </Tooltip>,
    );
    focusViaKeyboard(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("tooltip", { hidden: true }).hidden).toBe(true);
  });

  it("accepts a logical start side and a collision padding", () => {
    render(
      <Tooltip defaultOpen>
        <TooltipTrigger aria-label="Save">Save</TooltipTrigger>
        <TooltipContent side="start" collisionPadding={8}>
          Saved hint
        </TooltipContent>
      </Tooltip>,
    );
    const tip = screen.getByRole("tooltip", { hidden: true });
    expect(["start", "left"]).toContain(tip.getAttribute("data-side"));
  });

  it("drives the tooltip through a vendor controller", () => {
    const controller = createTooltipController();
    render(
      <Tooltip controller={controller}>
        <TooltipTrigger aria-label="Export">Export</TooltipTrigger>
        <TooltipContent>Download as CSV</TooltipContent>
      </Tooltip>,
    );
    const tip = screen.getByRole("tooltip", { hidden: true });
    expect(tip.hidden).toBe(true);
    act(() => {
      expect(controller.setOpen(true)).toBe(true);
    });
    expect(tip.hidden).toBe(false);
    act(() => {
      expect(controller.setOpen(false)).toBe(true);
    });
    expect(controller.isOpen()).toBe(false);
  });
});
