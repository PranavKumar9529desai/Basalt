import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConflictBanner } from "./ConflictBanner";

describe("ConflictBanner", () => {
  it("renders all three conflict actions and invokes their handlers", () => {
    const onKeepMine = vi.fn();
    const onSaveConflictCopy = vi.fn();
    const onDiscard = vi.fn();

    render(
      <ConflictBanner
        onKeepMine={onKeepMine}
        onSaveConflictCopy={onSaveConflictCopy}
        onDiscard={onDiscard}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
    fireEvent.click(screen.getByRole("button", { name: "Save conflict copy" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));

    expect(onKeepMine).toHaveBeenCalledTimes(1);
    expect(onSaveConflictCopy).toHaveBeenCalledTimes(1);
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});
