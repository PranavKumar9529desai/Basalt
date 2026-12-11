import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { DialogTrigger } from "@ui-sdk/react/dialog";
import { describe, expect, it, vi } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  createDialogController,
} from "./dialog";
import { DialogFrame } from "./dialog-frame";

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
    "[data-slot='dialog-content']",
  );
  expect(panel).toBeTruthy();
  return panel as HTMLElement;
}

function getBackdrop(): HTMLElement {
  const backdrop = document.querySelector<HTMLElement>(
    "[data-slot='dialog-backdrop']",
  );
  expect(backdrop).toBeTruthy();
  return backdrop as HTMLElement;
}

function getInsideButton(name: string): HTMLElement {
  return screen.getByRole("button", { name, hidden: true });
}

async function expectPanelClosed() {
  await waitFor(() => {
    expect(
      document.querySelector("[data-slot='dialog-content']"),
    ).toBeNull();
  });
}

function Uncontrolled({
  onOpenChange,
}: {
  onOpenChange?: (open: boolean, details: { reason: string }) => void;
}) {
  return (
    <Dialog onOpenChange={onOpenChange}>
      <DialogTrigger>Open dialog</DialogTrigger>
      <DialogContent overlayClassName="test-scrim">
        <DialogTitle>Settings title</DialogTitle>
        <DialogDescription>Dialog description text</DialogDescription>
        <button type="button">First action</button>
        <button type="button">Second action</button>
      </DialogContent>
    </Dialog>
  );
}

function ControlledSetState() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger>Toggle dialog</DialogTrigger>
        <DialogContent showCloseButton={false}>
          <DialogTitle>Controlled title</DialogTitle>
          <button type="button">Controlled action</button>
        </DialogContent>
      </Dialog>
      <output>{open ? "open-state" : "closed-state"}</output>
    </>
  );
}

function PluginLike() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) setOpen(false);
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogTitle>Plugin modal</DialogTitle>
          <button type="button">Plugin action</button>
        </DialogContent>
      </Dialog>
      <output>{open ? "plugin-open" : "plugin-closed"}</output>
    </>
  );
}

describe("Dialog", () => {
  it("opens on trigger press, moves focus inside, traps Tab, and Escape closes with focus back on the trigger", async () => {
    const onOpenChange =
      vi.fn<(open: boolean, details: { reason: string }) => void>();
    render(<Uncontrolled onOpenChange={onOpenChange} />);
    const trigger = screen.getByRole("button", { name: "Open dialog" });
    expect(document.querySelector("[data-slot='dialog-content']")).toBeNull();

    fireEvent.click(trigger);

    const panel = getPanel();
    const first = getInsideButton("First action");
    const second = getInsideButton("Second action");
    const close = getInsideButton("Close");
    expect(panel.contains(first)).toBe(true);
    expect(screen.getByRole("dialog", { hidden: true })).toBe(panel);
    await waitFor(() => {
      expect(document.activeElement).toBe(first);
    });
    expect(trigger.hasAttribute("data-open")).toBe(true);

    // Exit animation holds its end state instead of flashing at full
    // opacity while the vendor keeps the panel mounted to animate out.
    expect(panel.className).toContain("data-closed:animate-out");
    expect(panel.className).toContain("data-closed:fill-mode-both");
    const backdrop = getBackdrop();
    expect(backdrop.className).toContain("test-scrim");
    expect(backdrop.className).toContain("data-closed:animate-out");
    expect(backdrop.className).toContain("data-closed:fill-mode-both");

    fireEvent.keyDown(close, { key: "Tab" });
    await waitFor(() => {
      expect(document.activeElement).toBe(first);
    });

    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    await waitFor(() => {
      expect(document.activeElement).toBe(close);
    });
    expect(second).toBeTruthy();

    fireEvent.keyDown(close, { key: "Escape" });

    await expectPanelClosed();
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
    expect(trigger.hasAttribute("data-open")).toBe(false);
    expect(onOpenChange).toHaveBeenLastCalledWith(
      false,
      expect.objectContaining({ reason: "escape-key" }),
    );
  });

  it("closes on an outside press while modal", async () => {
    render(
      <>
        <Uncontrolled />
        <button type="button">Outside target</button>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open dialog" }));
    expect(getPanel().contains(getInsideButton("First action"))).toBe(true);

    fireEvent.pointerDown(screen.getByRole("button", { name: "Outside target" }));
    fireEvent.pointerUp(screen.getByRole("button", { name: "Outside target" }));

    await expectPanelClosed();
    expect(screen.getByRole("button", { name: "Outside target" })).toBeTruthy();
  });

  it("closes when the backdrop is pressed while modal", async () => {
    render(<Uncontrolled />);
    fireEvent.click(screen.getByRole("button", { name: "Open dialog" }));
    expect(getPanel().contains(getInsideButton("First action"))).toBe(true);

    fireEvent.pointerDown(getBackdrop());
    fireEvent.pointerUp(getBackdrop());

    await expectPanelClosed();
  });

  it("keeps the internal close button working and hides it with showCloseButton={false}", async () => {
    const first = render(<Uncontrolled />);
    fireEvent.click(screen.getByRole("button", { name: "Open dialog" }));
    fireEvent.click(getInsideButton("Close"));
    await expectPanelClosed();
    first.unmount();

    render(
      <Dialog defaultOpen>
        <DialogContent showCloseButton={false}>
          <DialogTitle>No close button</DialogTitle>
          <button type="button">Body action</button>
        </DialogContent>
      </Dialog>,
    );
    expect(getPanel().contains(getInsideButton("Body action"))).toBe(true);
    expect(
      screen.queryAllByRole("button", { name: "Close", hidden: true }),
    ).toHaveLength(0);
  });

  it("follows the controlled open state when the owner passes its setState directly", async () => {
    render(<ControlledSetState />);
    const trigger = screen.getByRole("button", { name: "Toggle dialog" });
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

  it("mounts open from controlled open={true} and closes through onOpenChange", async () => {
    render(<PluginLike />);
    expect(screen.getByText("plugin-open")).toBeTruthy();
    expect(getPanel().contains(getInsideButton("Plugin action"))).toBe(true);

    fireEvent.keyDown(getInsideButton("Plugin action"), { key: "Escape" });

    await expectPanelClosed();
    expect(screen.getByText("plugin-closed")).toBeTruthy();
  });

  it("leaves a non-modal dialog open on outside press, renders no backdrop, and Escape still closes it", async () => {
    const onOpenChange =
      vi.fn<(open: boolean, details: { reason: string }) => void>();
    render(
      <>
        <Dialog modal={false} onOpenChange={onOpenChange}>
          <DialogTrigger>Open notes</DialogTrigger>
          <DialogContent showCloseButton={false}>
            <DialogTitle>Notes</DialogTitle>
            <button type="button">Note action</button>
          </DialogContent>
        </Dialog>
        <button type="button">Outside target</button>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open notes" }));
    expect(getPanel().contains(getInsideButton("Note action"))).toBe(true);
    expect(document.querySelector("[data-slot='dialog-backdrop']")).toBeNull();

    fireEvent.pointerDown(screen.getByRole("button", { name: "Outside target" }));
    fireEvent.pointerUp(screen.getByRole("button", { name: "Outside target" }));
    expect(getPanel()).toBeTruthy();

    getInsideButton("Note action").focus();
    fireEvent.keyDown(getInsideButton("Note action"), { key: "Escape" });
    await expectPanelClosed();
    expect(onOpenChange).toHaveBeenLastCalledWith(
      false,
      expect.objectContaining({ reason: "escape-key" }),
    );
  });

  it("renders DialogFrame title and description with its children", () => {
    render(
      <Dialog open onOpenChange={vi.fn()}>
        <DialogFrame title="Confirm delete" description="This cannot be undone">
          <DialogFooter>
            <button type="button">OK</button>
          </DialogFooter>
        </DialogFrame>
      </Dialog>,
    );

    const panel = getPanel();
    expect(screen.getByRole("heading", { name: "Confirm delete", hidden: true })).toBeTruthy();
    expect(panel.textContent).toContain("This cannot be undone");
    expect(panel.contains(getInsideButton("OK"))).toBe(true);
  });
  it("opens and closes through a vendor controller", async () => {
    const controller = createDialogController();
    render(
      <Dialog controller={controller}>
        <DialogContent>
          <DialogTitle>Controlled dialog</DialogTitle>
          <DialogDescription>Driven from outside</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    expect(controller.isOpen()).toBe(false);
    expect(document.querySelector("[data-slot='dialog-content']")).toBeNull();
    act(() => {
      expect(controller.setOpen(true)).toBe(true);
    });
    expect(controller.isOpen()).toBe(true);
    expect(getPanel().textContent).toContain("Controlled dialog");
    act(() => {
      expect(controller.setOpen(false)).toBe(true);
    });
    await waitFor(() => {
      expect(document.querySelector("[data-slot='dialog-content']")).toBeNull();
    });
  });

  it("forwards the full details object including cancel and source", async () => {
    const onOpenChange = vi.fn();
    render(
      <>
        <Dialog onOpenChange={onOpenChange}>
          <DialogTrigger>Open details dialog</DialogTrigger>
          <DialogContent>
            <DialogTitle>Details dialog</DialogTitle>
          </DialogContent>
        </Dialog>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open details dialog" }));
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
