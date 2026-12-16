import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Dialog } from "./dialog";
import { DialogFrame } from "./dialog-frame";

Element.prototype.getAnimations = () => [];

function Frame({
  description,
  onOpenChange,
}: {
  description?: string;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogFrame title="Delete note?" description={description}>
        <p>Body copy</p>
        <button type="button">Confirm</button>
      </DialogFrame>
    </Dialog>
  );
}

describe("DialogFrame", () => {
  it("renders title, description and children inside the dialog content", () => {
    render(<Frame description="This cannot be undone." />);
    const panel = document.querySelector("[data-slot='dialog-content']");
    expect(panel).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Delete note?" })).toBeTruthy();
    expect(screen.getByText("This cannot be undone.")).toBeTruthy();
    expect(screen.getByText("Body copy")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
    expect(panel?.textContent).toContain("Delete note?");
  });

  it("omits the description element when no description is given", () => {
    render(<Frame />);
    expect(screen.getByRole("heading", { name: "Delete note?" })).toBeTruthy();
    expect(screen.queryByText("This cannot be undone.")).toBeNull();
  });

  it("closes through the content close button", () => {
    const onOpenChange = vi.fn((open: boolean) => {
      void open;
    });
    render(<Frame description="Details" onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ reason: "close-press" }),
    );
  });
});
