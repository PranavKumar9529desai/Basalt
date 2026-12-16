import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog";
import { ConfirmDialog } from "./ConfirmDialog";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const base = {
  open: true,
  onOpenChange: vi.fn(),
  title: "Delete thing?",
  description: "Deletes the thing everywhere",
  onConfirm: vi.fn(),
};

function Harness({
  onConfirm,
}: {
  onConfirm: () => void | Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open confirm</button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete thing?"
        description="Deletes the thing everywhere"
        onConfirm={onConfirm}
      />
    </>
  );
}

function openConfirm() {
  fireEvent.click(screen.getByRole("button", { name: "Open confirm" }));
  return screen.getByRole("alertdialog");
}

describe("ConfirmDialog agent confirm gating", () => {
  it("gates the confirm button with the description for the destructive variant", () => {
    render(<ConfirmDialog {...base} variant="destructive" confirmLabel="Delete" />);
    const button = screen.getByRole("button", { name: "Delete" });
    expect(button.getAttribute("data-agent-confirm")).toBe(
      "Deletes the thing everywhere",
    );
  });

  it("renders destructive confirm styles so it is not an ordinary grey button", () => {
    render(<ConfirmDialog {...base} variant="destructive" confirmLabel="Delete" />);
    const button = screen.getByRole("button", { name: "Delete" });
    expect(button.className).toContain("bg-[var(--sat-state-danger)]");
    expect(button.className).toContain("text-[var(--sat-text-inverse)]");
  });

  it("renders both closes through the canonical Button", () => {
    render(<ConfirmDialog {...base} variant="destructive" confirmLabel="Delete" />);
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const confirm = screen.getByRole("button", { name: "Delete" });
    for (const button of [cancel, confirm]) {
      expect(button.className).toContain("h-[30px]");
      expect(button.className).toContain("px-3");
      expect(button.getAttribute("data-slot")).toBe("button");
    }
    expect(confirm.className).toContain("hover:opacity-90");
  });

  it("leaves the confirm button ungated for the default variant", () => {
    render(<ConfirmDialog {...base} />);
    const button = screen.getByRole("button", { name: "Confirm" });
    expect(button.hasAttribute("data-agent-confirm")).toBe(false);
  });

  it("prefers an explicit confirmText over the description", () => {
    render(
      <ConfirmDialog
        {...base}
        variant="destructive"
        confirmLabel="Delete"
        confirmText="Deletes it now"
      />,
    );
    const button = screen.getByRole("button", { name: "Delete" });
    expect(button.getAttribute("data-agent-confirm")).toBe("Deletes it now");
  });

  it("gates a default-variant dialog when confirmText is given", () => {
    render(<ConfirmDialog {...base} confirmText="Merges #a into #b" />);
    const button = screen.getByRole("button", { name: "Confirm" });
    expect(button.getAttribute("data-agent-confirm")).toBe("Merges #a into #b");
  });
});

describe("ConfirmDialog pending contract", () => {
  it("shows Working… with pending attributes and refuses Escape until the action resolves", async () => {
    const pending = deferred<void>();
    render(<Harness onConfirm={() => pending.promise} />);
    openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    const working = screen.getByRole("button", { name: "Working…" });
    expect(working.getAttribute("data-pending")).toBe("");
    expect(working.getAttribute("aria-busy")).toBe("true");
    expect(working.getAttribute("aria-disabled")).toBe("true");

    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeTruthy();

    await act(async () => {
      pending.resolve();
    });
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull(),
    );
  });

  it("keeps the dialog open and shows the rejection inline", async () => {
    const pending = deferred<void>();
    render(<Harness onConfirm={() => pending.promise} />);
    openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await act(async () => {
      pending.reject(new Error("Could not delete the thing"));
    });

    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "Could not delete the thing",
    );
    expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
  });

  it("ignores a rejection that settles after a force-close and reopen", async () => {
    const pending = deferred<void>();
    const props = { ...base, onConfirm: () => pending.promise };
    const { rerender } = render(<ConfirmDialog {...props} open />);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    rerender(<ConfirmDialog {...props} open={false} />);
    rerender(<ConfirmDialog {...props} open />);

    await act(async () => {
      pending.reject(new Error("Late failure from previous open"));
    });

    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears a rejection error when it is opened again", async () => {
    const pending = deferred<void>();
    render(<Harness onConfirm={() => pending.promise} />);
    openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await act(async () => {
      pending.reject(new Error("Could not delete the thing"));
    });
    expect(screen.getByRole("alert")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull(),
    );
    openConfirm();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("closes when a synchronous confirm resolves", async () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull(),
    );
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("ConfirmDialog nested in a dialog", () => {
  it("closes only the inner confirm on Escape", async () => {
    function Nested() {
      const [outer, setOuter] = useState(true);
      const [inner, setInner] = useState(true);
      return (
        <Dialog open={outer} onOpenChange={setOuter}>
          <DialogContent showCloseButton={false}>
            <DialogTitle>File recovery</DialogTitle>
            <DialogDescription>Restore a version.</DialogDescription>
            <ConfirmDialog
              open={inner}
              onOpenChange={setInner}
              title="Restore this version?"
              description="Recreates selectedName."
              confirmLabel="Restore"
              confirmText={'Recreates "selectedName"'}
              onConfirm={vi.fn()}
            />
          </DialogContent>
        </Dialog>
      );
    }

    render(<Nested />);
    const inner = screen.getByRole("alertdialog");
    fireEvent.keyDown(inner, { key: "Escape" });

    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull(),
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("ConfirmDialog footer layout", () => {
  it("renders Cancel and confirm in a single right-aligned row at content width", () => {
    render(
      <ConfirmDialog
        {...base}
        variant="destructive"
        confirmLabel="Delete"
      />,
    );
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const confirm = screen.getByRole("button", { name: "Delete" });
    const footer = document.querySelector('[data-slot="dialog-footer"]');
    expect(footer).toBeTruthy();
    expect(footer?.className).toContain("sm:flex-row");
    expect(footer?.className).toContain("sm:justify-end");
    expect(footer?.contains(confirm)).toBe(true);
    expect(cancel.className).not.toContain("w-full");
    expect(confirm.className).not.toContain("w-full");
    // Older ghost cancel (no boxed outline) + destructive confirm.
    expect(cancel.className).toContain("hover:bg-transparent");
    expect(cancel.className).not.toContain("border-[var(--sat-layout-border)]");
    expect(confirm.className).toContain("bg-[var(--sat-state-danger)]");
  });

  it("keeps the footer mounted with a long description", () => {
    render(
      <ConfirmDialog
        {...base}
        description={"A very long description. ".repeat(200)}
        variant="destructive"
        confirmLabel="Delete"
      />,
    );
    const content = screen.getByRole("alertdialog");
    expect(content.className).toContain("overflow-hidden");
    expect(content.className).toContain("flex-col");
    const footer = document.querySelector('[data-slot="dialog-footer"]');
    expect(footer).toBeTruthy();
    expect(
      footer?.contains(screen.getByRole("button", { name: "Cancel" })),
    ).toBe(true);
    expect(
      footer?.contains(screen.getByRole("button", { name: "Delete" })),
    ).toBe(true);
  });
});
