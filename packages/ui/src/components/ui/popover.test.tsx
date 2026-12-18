import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { PopoverTitle } from "@ui-sdk/react/popover";
import { describe, expect, it, vi } from "vitest";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  createPopoverController,
} from "./popover";

HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = () => undefined;
Element.prototype.checkVisibility = () => true;

// jsdom has no top-layer popover rendering, so vendor content reads as
// hidden to role queries; the hidden option keeps the queries honest
// about DOM presence, focus and dismissal without layout assertions.
function getPanel(): HTMLElement {
  const panel = document.querySelector<HTMLElement>(
    "[data-slot='popover-content']",
  );
  expect(panel).toBeTruthy();
  return panel as HTMLElement;
}

function getInsideButton(name: string): HTMLElement {
  return screen.getByRole("button", { name, hidden: true });
}

function Uncontrolled({
  onOpenChange,
}: {
  onOpenChange?: (open: boolean, details: { reason: string }) => void;
}) {
  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger>Open details</PopoverTrigger>
      <PopoverContent aria-label="Details panel">
        <button type="button">Inside action</button>
      </PopoverContent>
    </Popover>
  );
}

function Controlled() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger>Toggle panel</PopoverTrigger>
        <PopoverContent aria-label="Controlled panel">
          <button type="button">Controlled action</button>
        </PopoverContent>
      </Popover>
      <output>{open ? "open-state" : "closed-state"}</output>
    </>
  );
}

function IgnoringControlled({ onOpenChange }: { onOpenChange: () => void }) {
  return (
    <Popover open={false} onOpenChange={onOpenChange}>
      <PopoverTrigger>Locked panel</PopoverTrigger>
      <PopoverContent aria-label="Locked panel body">
        <button type="button">Locked action</button>
      </PopoverContent>
    </Popover>
  );
}

async function expectPanelClosed() {
  await waitFor(() => {
    expect(
      document.querySelector("[data-slot='popover-content']"),
    ).toBeNull();
  });
}

describe("Popover", () => {
  it("opens on trigger press, moves focus inside, and Escape closes with focus back on the trigger", async () => {
    const onOpenChange = vi.fn<(open: boolean, details: { reason: string }) => void>();
    render(<Uncontrolled onOpenChange={onOpenChange} />);
    const trigger = screen.getByRole("button", { name: "Open details" });
    expect(document.querySelector("[data-slot='popover-content']")).toBeNull();

    fireEvent.click(trigger);

    const panel = getPanel();
    const inside = getInsideButton("Inside action");
    expect(panel.getAttribute("aria-label")).toBe("Details panel");
    expect(panel.contains(inside)).toBe(true);
    await waitFor(() => {
      expect(document.activeElement).toBe(inside);
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    fireEvent.keyDown(inside, { key: "Escape" });

    await expectPanelClosed();
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(onOpenChange).toHaveBeenLastCalledWith(
      false,
      expect.objectContaining({ reason: "escape-key" }),
    );
  });

  it("closes on an outside press", async () => {
    render(
      <>
        <Uncontrolled />
        <button type="button">Outside target</button>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    expect(getPanel().contains(getInsideButton("Inside action"))).toBe(true);

    fireEvent.pointerDown(screen.getByRole("button", { name: "Outside target" }));

    await expectPanelClosed();
    expect(screen.getByRole("button", { name: "Outside target" })).toBeTruthy();
  });

  it("refuses focus loss quietly but reports deliberate dismissals when not dismissible", () => {
    const onOpenChange = vi.fn();
    const onDismissAttempt = vi.fn();
    render(
      <>
        <button type="button">Outside target</button>
        <Popover
          open
          dismissible={false}
          onOpenChange={onOpenChange}
          onDismissAttempt={onDismissAttempt}
        >
          <PopoverContent aria-label="Pinned panel">
            <button type="button">Pinned action</button>
          </PopoverContent>
        </Popover>
      </>,
    );
    const inside = getInsideButton("Pinned action");
    const outside = screen.getByRole("button", { name: "Outside target" });

    // Focus leaving is refused without a word: the composer hands focus back
    // to the editor after every pick.
    act(() => inside.focus());
    act(() => outside.focus());
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onDismissAttempt).not.toHaveBeenCalled();

    fireEvent.keyDown(inside, { key: "Escape" });
    expect(onDismissAttempt).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: "escape-key" }),
    );

    fireEvent.pointerDown(outside);
    expect(onDismissAttempt).toHaveBeenLastCalledWith(
      expect.objectContaining({ reason: "outside-press" }),
    );
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("follows the controlled open state", async () => {
    render(<Controlled />);
    const trigger = screen.getByRole("button", { name: "Toggle panel" });
    expect(screen.getByText("closed-state")).toBeTruthy();

    fireEvent.click(trigger);
    expect(screen.getByText("open-state")).toBeTruthy();
    expect(getPanel().contains(getInsideButton("Controlled action"))).toBe(
      true,
    );

    fireEvent.keyDown(getInsideButton("Controlled action"), {
      key: "Escape",
    });
    await expectPanelClosed();
    expect(screen.getByText("closed-state")).toBeTruthy();
  });

  it("stays closed when a controlled owner ignores the change request", () => {
    const onOpenChange = vi.fn(() => undefined);
    render(<IgnoringControlled onOpenChange={onOpenChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Locked panel" }));

    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-slot='popover-content']")).toBeNull();
  });

  it("keeps a render element's own click handler, label and trigger children", () => {
    const onClick = vi.fn(() => undefined);
    render(
      <Popover>
        <PopoverTrigger
          render={
            <button type="button" aria-label="Save" onClick={onClick} />
          }
        >
          Save label
        </PopoverTrigger>
        <PopoverContent aria-label="Save panel">
          <button type="button">Save action</button>
        </PopoverContent>
      </Popover>,
    );
    const trigger = screen.getByRole("button", { name: "Save" });
    expect(trigger.textContent).toBe("Save label");

    fireEvent.click(trigger);

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(getPanel().contains(getInsideButton("Save action"))).toBe(true);
  });

  it("opens from a self-closing render element carrying its own children", () => {
    render(
      <Popover>
        <PopoverTrigger
          render={<button type="button">Render child label</button>}
        />
        <PopoverContent aria-label="Render panel">
          <button type="button">Render action</button>
        </PopoverContent>
      </Popover>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Render child label" }),
    );

    expect(getPanel().contains(getInsideButton("Render action"))).toBe(true);
  });

  it("renders inside an overflow-hidden ancestor in place", () => {
    render(
      <div style={{ overflow: "hidden" }} data-testid="clip-ancestor">
        <Popover>
          <PopoverTrigger>Clipped trigger</PopoverTrigger>
          <PopoverContent aria-label="Clipped panel">
            <button type="button">Clipped action</button>
          </PopoverContent>
        </Popover>
      </div>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Clipped trigger" }));

    const panel = getPanel();
    expect(screen.getByTestId("clip-ancestor").contains(panel)).toBe(true);
    expect(panel.contains(getInsideButton("Clipped action"))).toBe(true);
  });

  it("leaves focus where it was with none initial and final focus", async () => {
    render(
      <>
        <input aria-label="Editor surface" />
        <Popover>
          <PopoverTrigger>Composer trigger</PopoverTrigger>
          <PopoverContent
            aria-label="Composer panel"
            initialFocus="none"
            finalFocus="none"
          >
            <button type="button">Composer action</button>
          </PopoverContent>
        </Popover>
      </>,
    );
    const editor = screen.getByLabelText("Editor surface");
    act(() => {
      (editor as HTMLElement).focus();
    });

    fireEvent.click(screen.getByRole("button", { name: "Composer trigger" }));

    expect(getPanel().contains(getInsideButton("Composer action"))).toBe(true);
    expect(document.activeElement).toBe(editor);

    fireEvent.keyDown(getPanel(), { key: "Escape" });

    await expectPanelClosed();
    expect(document.activeElement).toBe(editor);
  });

  it("opens by default when defaultOpen is set and names the panel from its title", () => {
    render(
      <Popover defaultOpen>
        <PopoverTrigger>Title trigger</PopoverTrigger>
        <PopoverContent>
          <PopoverTitle>Titled panel</PopoverTitle>
          <button type="button">Titled action</button>
        </PopoverContent>
      </Popover>,
    );

    const panel = getPanel();
    const titleId = panel.getAttribute("aria-labelledby");
    expect(titleId).toBeTruthy();
    expect(document.getElementById(titleId ?? "")?.textContent).toBe(
      "Titled panel",
    );
    expect(screen.getByRole("dialog", { hidden: true })).toBe(panel);
    expect(
      screen
        .getByRole("button", { name: "Title trigger" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    expect(getInsideButton("Titled action")).toBeTruthy();
  });

  it("passes the escape-key reason to a two-argument onOpenChange handler", async () => {
    const seen: Array<{ open: boolean; reason: string }> = [];
    render(
      <Popover
        onOpenChange={(open, details) => {
          seen.push({ open, reason: details.reason });
        }}
      >
        <PopoverTrigger>Reason trigger</PopoverTrigger>
        <PopoverContent aria-label="Reason panel">
          <button type="button">Reason action</button>
        </PopoverContent>
      </Popover>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Reason trigger" }));
    fireEvent.keyDown(getInsideButton("Reason action"), { key: "Escape" });

    await expectPanelClosed();
    expect(seen).toContainEqual({ open: false, reason: "escape-key" });
    expect(seen.some((entry) => entry.open)).toBe(true);
  });
  it("opens and closes through a vendor controller, with the surface slot rendered", async () => {
    const controller = createPopoverController();
    render(
      <Popover controller={controller}>
        <PopoverTrigger>Controller popover</PopoverTrigger>
        <PopoverContent>
          <PopoverTitle>Controlled panel</PopoverTitle>
          <p>Panel body</p>
        </PopoverContent>
      </Popover>,
    );
    expect(controller.isOpen()).toBe(false);
    act(() => {
      expect(controller.setOpen(true)).toBe(true);
    });
    expect(controller.isOpen()).toBe(true);
    const panel = getPanel();
    expect(panel.getAttribute("data-slot")).toBe("popover-content");
    expect(panel.textContent).toContain("Controlled panel");
    act(() => {
      expect(controller.setOpen(false)).toBe(true);
    });
    await waitFor(() => {
      expect(document.querySelector("[data-slot='popover-content']")).toBeNull();
    });
  });

  it("forwards the full open-change details including cancel and source", () => {
    const onOpenChange = vi.fn();
    render(
      <Popover onOpenChange={onOpenChange}>
        <PopoverTrigger>Details popover</PopoverTrigger>
        <PopoverContent>
          <p>Details body</p>
        </PopoverContent>
      </Popover>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Details popover" }));
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    const details = onOpenChange.mock.calls[0]?.[1] as {
      reason: string;
      source: string;
      cancel: unknown;
    };
    expect(details.reason).toBe("trigger-press");
    expect(typeof details.source).toBe("string");
    expect(typeof details.cancel).toBe("function");
  });
});
