import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import type * as React from "react";
import { describe, expect, it, vi } from "vitest";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createAlertDialogController,
  createConfirm,
} from "./alert-dialog";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type OpenChangeDetails = { reason: string; returnValue?: string };

interface HarnessProps {
  onOpenChange?: (open: boolean, details: OpenChangeDetails) => void;
  onConfirm?: (event: Event | undefined, details: { source: string }) => unknown;
}

function Harness({ onOpenChange, onConfirm }: HarnessProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open dialog</button>
      <AlertDialog
        open={open}
        onOpenChange={(next, details) => {
          setOpen(next);
          onOpenChange?.(next, details);
        }}
      >
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes the item.
          </AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose value="confirm" action={onConfirm}>
            Delete
          </AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: "Open dialog" }));
  return screen.getByRole("alertdialog");
}

describe("AlertDialog surface", () => {
  it("stays unmounted until the trigger opens it, then names and describes itself", () => {
    render(<Harness />);
    expect(screen.queryByRole("alertdialog")).toBeNull();

    const dialog = openDialog();
    expect(within(dialog).getByRole("heading", { name: "Delete this?" })).toBeTruthy();
    expect(within(dialog).getByText("This permanently deletes the item.")).toBeTruthy();
  });

  it("focuses Cancel when it opens", async () => {
    render(<Harness />);
    openDialog();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Cancel" }),
      ),
    );
  });

  it("closes on Escape while idle", () => {
    render(<Harness />);
    const dialog = openDialog();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("refuses an outside press (always modal)", () => {
    render(<Harness />);
    openDialog();
    const backdrop = document.querySelector(
      '[data-slot="alert-dialog-backdrop"]',
    ) as HTMLElement;
    expect(backdrop).not.toBeNull();
    fireEvent.pointerDown(backdrop, { clientX: 1, clientY: 1 });
    fireEvent.pointerUp(backdrop, { clientX: 1, clientY: 1 });
    fireEvent.click(backdrop, { clientX: 1, clientY: 1 });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });
});

describe("AlertDialog pending action", () => {
  it("marks the confirm pending, shows its pending label, and refuses Escape until it resolves", async () => {
    const pending = deferred<void>();
    const onOpenChange = vi.fn();
    render(
      <AlertDialog open onOpenChange={onOpenChange}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>This permanently deletes the item.</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            action={() => pending.promise}
            render={(props, state) => (
              <button {...(props as React.ComponentProps<"button">)}>
                {state.pending ? "Working…" : "Delete"}
              </button>
            )}
          />
        </AlertDialogContent>
      </AlertDialog>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const working = screen.getByRole("button", { name: "Working…" });
    expect(working.getAttribute("data-pending")).toBe("");
    expect(working.getAttribute("aria-busy")).toBe("true");
    expect(working.getAttribute("aria-disabled")).toBe("true");

    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();

    await act(async () => {
      pending.resolve();
    });
    await waitFor(() =>
      expect(onOpenChange).toHaveBeenCalledWith(
        false,
        expect.objectContaining({ returnValue: "confirm" }),
      ),
    );
  });

  it("stays open and surfaces the rejection through render", async () => {
    const pending = deferred<void>();
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            action={() => pending.promise}
            render={(props, state) => (
              <span>
                <button {...(props as React.ComponentProps<"button">)}>
                  {state.pending ? "Working…" : "Delete"}
                </button>
                {state.error instanceof Error && (
                  <output role="alert">{state.error.message}</output>
                )}
              </span>
            )}
          />
        </AlertDialogContent>
      </AlertDialog>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await act(async () => {
      pending.reject(new Error("Could not delete"));
    });

    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Could not delete");
    expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
  });
});

describe("AlertDialog destructive variant", () => {
  it("renders destructive classes and the default agent gate", () => {
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose value="confirm" variant="destructive">
            Delete
          </AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );

    const confirm = screen.getByRole("button", { name: "Delete" });
    expect(confirm.className).toContain("bg-[var(--sat-state-danger)]");
    expect(confirm.className).toContain("text-[var(--sat-text-inverse)]");
    expect(confirm.getAttribute("data-agent-confirm")).toBe("Destructive action");
  });

  it("renders the canonical Button geometry for both closes by default", () => {
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose value="confirm" variant="destructive">
            Delete
          </AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );

    const cancel = screen.getByRole("button", { name: "Cancel" });
    const confirm = screen.getByRole("button", { name: "Delete" });
    for (const button of [cancel, confirm]) {
      expect(button.className).toContain("h-[30px]");
      expect(button.className).toContain("px-3");
      expect(button.getAttribute("data-slot")).toBe("button");
    }
    expect(confirm.className).toContain("hover:opacity-90");
  });

  it("lets an explicit data-agent-confirm win over the destructive default", () => {
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            variant="destructive"
            data-agent-confirm="Deletes the note permanently"
          >
            Delete
          </AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );

    expect(
      screen.getByRole("button", { name: "Delete" }).getAttribute("data-agent-confirm"),
    ).toBe("Deletes the note permanently");
  });
});

describe("AlertDialog factories", () => {
  it("exposes the controller and confirm factories", () => {
    expect(typeof createAlertDialogController).toBe("function");
    expect(typeof createConfirm).toBe("function");
    expect(typeof createAlertDialogController().open).toBe("function");
    expect(typeof createConfirm().controller.open).toBe("function");
  });
});
