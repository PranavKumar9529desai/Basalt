import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";

const base = {
  open: true,
  onOpenChange: vi.fn(),
  title: "Delete thing?",
  description: "Deletes the thing everywhere",
  onConfirm: vi.fn(),
};

describe("ConfirmDialog agent confirm gating", () => {
  it("gates the confirm button with the description for the destructive variant", () => {
    render(<ConfirmDialog {...base} variant="destructive" confirmLabel="Delete" />);
    const button = screen.getByRole("button", { name: "Delete" });
    expect(button.getAttribute("data-agent-confirm")).toBe(
      "Deletes the thing everywhere",
    );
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
