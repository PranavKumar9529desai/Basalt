/**
 * Agent snapshot seam for KanbanSettings naming: both display switches are
 * labelled, and setting one flips the board pref.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { useBoardPrefsStore } from "../store";
import { AddCardInput } from "./AddCardInput";
import { KanbanSettings } from "./KanbanSettings";

const agent = createAgent();

function live(label: string) {
  return agent
    .snapshot()
    .find((item) => item.label === label && !item.offPage);
}

describe("KanbanSettings agent snapshot", () => {
  it("renders canonical ghost/default variant classes at Button call sites", () => {
    useBoardPrefsStore.setState({ hideDates: false, hideTags: false });
    const { unmount } = render(<KanbanSettings />);
    const docked = screen.getByRole("button", { name: "Board settings" });
    // canonical ghost, not the legacy sat-ghost wash
    expect(docked.className).toContain("hover:bg-[var(--sat-surface-3)]");
    expect(docked.className).not.toContain("hover:bg-transparent");
    unmount();

    render(<KanbanSettings floating />);
    const floating = screen.getByRole("button", { name: "Board settings" });
    // canonical default, not the legacy sat-primary opacity hover
    expect(floating.className).toContain(
      "[a]:hover:bg-[var(--sat-accent-primary)]/80",
    );
    expect(floating.className).not.toContain("hover:opacity-90");
    cleanup();

    render(<AddCardInput onAdd={() => undefined} />);
    const addCard = screen.getByRole("button", { name: /Add a card/ });
    expect(addCard.className).toContain("hover:bg-[var(--sat-surface-3)]");
    expect(addCard.className).not.toContain("hover:bg-transparent");
  });

  it("labels Hide dates / Hide tags switches and toggles them", async () => {
    useBoardPrefsStore.setState({ hideDates: false, hideTags: false });
    render(<KanbanSettings />);

    const trigger = live("Board settings");
    expect(trigger).toBeTruthy();
    const opened = await agent.act({
      steps: [{ ref: trigger!.ref, action: "press" }],
    });
    expect(opened.ok).toBe(true);

    const hideDates = live("Hide dates");
    const hideTags = live("Hide tags");
    expect(hideDates).toBeTruthy();
    expect(hideTags).toBeTruthy();

    const toggled = await agent.act({
      steps: [{ ref: hideDates!.ref, action: "setChecked", args: [true] }],
    });
    expect(toggled.ok).toBe(true);
    expect(useBoardPrefsStore.getState().hideDates).toBe(true);
  });
});
