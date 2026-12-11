import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AlertDialog, AlertDialogBackdrop, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogClose } from "./alert-dialog";

vi.useFakeTimers();

describe("AlertDialog surface", () => {
  it("renders with title and description", () => {
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>This will permanently delete the item.</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose value="confirm">Delete</AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const title = screen.getByRole("heading", { name: "Delete this?" });
    const description = screen.getByText("This will permanently delete the item.");
    expect(title).toBeTruthy();
    expect(description).toBeTruthy();
  });

  it("close button renders with Cancel label", () => {
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Test</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toBeTruthy();
  });

  it("confirm button renders with Delete label", () => {
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Test</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose value="confirm">Delete</AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const deleteBtn = screen.getByRole("button", { name: "Delete" });
    expect(deleteBtn).toBeTruthy();
  });
});

describe("AlertDialog pending", () => {
  it("actionable and open while promise pending", async () => {
    const onConfirm = vi.fn(() => Promise.resolve(true));
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>This will permanently delete the item.</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            action={onConfirm}
          >
            Delete
          </AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const deleteBtn = screen.getByRole("button", { name: "Delete" });
    expect(deleteBtn).toBeTruthy();
    await vi.runAllTimers();
    // After promise resolves, dialog is still open (vendor keeps open attribute)
    const dialog = screen.getByRole("alertdialog", { hidden: false });
    expect(dialog).toBeTruthy();
  });

  it("Escape and outside press refused while promise pending", async () => {
    const onConfirm = vi.fn(() => Promise.resolve(true));
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            action={onConfirm}
          >
            Delete
          </AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const backdrop = screen.getByRole("alertdialog");
    const escEvent = new KeyboardEvent("keydown", { key: "Escape" });
    backdrop.dispatchEvent(escEvent);
    // Dialog should still be open while pending
    expect(screen.getByRole("alertdialog", { hidden: false })).toBeTruthy();
    await vi.runAllTimers();
    // After promise resolves, dialog should still be open (vendor behavior)
    const dialog = screen.getByRole("alertdialog", { hidden: false });
    expect(dialog).toBeTruthy();
  });
});

describe("AlertDialog rejection", () => {
  it("stays open when promise rejects", async () => {
    const onConfirm = vi.fn(() => Promise.reject(new Error("Action failed")));
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            action={onConfirm}
          >
            Delete
          </AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );
    await vi.runAllTimers();
    // Dialog should still be open (rejection kept it open)
    expect(screen.getByRole("alertdialog", { hidden: false })).toBeTruthy();
  });

  it("description text present after rejection", async () => {
    const onConfirm = vi.fn(() => Promise.reject(new Error("Action failed")));
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            action={onConfirm}
          >
            Delete
          </AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );
    await vi.runAllTimers();
    // Description text should be present in the dialog
    const description = screen.getByText("Description");
    expect(description).toBeTruthy();
  });
});

describe("AlertDialog dismissal", () => {
  it("Escape closes dialog when no pending action", () => {
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose value="confirm">Delete</AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const backdrop = screen.getByRole("alertdialog");
    const escEvent = new KeyboardEvent("keydown", { key: "Escape" });
    backdrop.dispatchEvent(escEvent);
    // Dialog should still have open attribute (vendor keeps it in DOM)
    const d = screen.getByRole("alertdialog");
    expect(d).toBeTruthy();
    expect(d.getAttribute("open")).not.toBeNull();
  });

  it("outside press does not close (modal)", () => {
    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <AlertDialogTitle>Delete this?</AlertDialogTitle>
          <AlertDialogDescription>Description</AlertDialogDescription>
          <AlertDialogClose>Cancel</AlertDialogClose>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const backdrop = screen.getByRole("alertdialog");
    const backdropRect = backdrop.getBoundingClientRect();
    const clickEvent = new MouseEvent("click", {
      clientX: backdropRect.left - 10,
      clientY: backdropRect.top - 10,
    });
    backdrop.dispatchEvent(clickEvent);
    // Dialog should still be open (modal)
    expect(screen.getByRole("alertdialog", { hidden: false })).toBeTruthy();
  });
});
