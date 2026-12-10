import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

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
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(tip.hidden).toBe(false);

    act(() => trigger.blur());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("closes on Escape and leaves focus on the trigger", () => {
    const onOpenChange = vi.fn((open: boolean) => {
      void open;
    });
    render(<Hint onOpenChange={onOpenChange} />);
    const trigger = screen.getByRole("button", { name: "Save" });
    focusViaKeyboard(trigger);
    expect(onOpenChange).toHaveBeenCalledWith(true);

    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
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
    expect(onOpenChange).not.toHaveBeenCalledWith(true);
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
});
