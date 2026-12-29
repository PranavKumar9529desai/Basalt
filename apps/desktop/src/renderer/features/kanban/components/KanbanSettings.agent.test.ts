/**
 * Agent snapshot seam for native KanbanSettings: the trigger, both display
 * switches and both segmented controls are labelled and wired to BoardPrefs.
 */
import { fireEvent, screen } from "@testing-library/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { createBoardPrefs, type BoardPrefs } from "../lib/boardPrefs";
import { mountNativeAddCardInput } from "./native/addCardInput";
import { mountKanbanSettings } from "./native/settings";

const agent = createAgent();
const cleanups: Array<() => void> = [];

function live(label: string) {
  return agent
    .snapshot()
    .find((item) => item.label === label && !item.offPage);
}

function mountSettings(prefs: BoardPrefs, floating = false) {
  const handle = mountKanbanSettings(prefs, { floating });
  document.body.appendChild(handle.element);
  cleanups.push(() => handle.destroy());
  return handle;
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.replaceChildren();
  document.body.replaceChildren();
});

describe("KanbanSettings agent snapshot", () => {
  it("uses distinct docked and floating trigger styling and a quiet add-card action", () => {
    const prefs = createBoardPrefs();
    const dockedHandle = mountSettings(prefs);
    const docked = screen.getByRole("button", { name: "Board settings" });
    expect(docked.className).toContain("hover:bg-[var(--sat-wash-hover)]");
    expect(dockedHandle.element).toBe(docked);
    dockedHandle.destroy();

    mountSettings(prefs, true);
    const floating = screen.getByRole("button", { name: "Board settings" });
    expect(floating.className).toContain("rounded-full");
    expect(floating.className).toContain("shadow-[var(--sat-shadow-md)]");

    const addInput = mountNativeAddCardInput({ onAdd: vi.fn(), laneTitle: "To Do" });
    document.body.appendChild(addInput.element);
    cleanups.push(() => addInput.destroy());
    const addCard = screen.getByRole("button", { name: /Add a card/ });
    expect(addCard.className).toContain("hover:bg-transparent");
    expect(addCard.className).not.toContain("hover:bg-[var(--sat-surface-3)]");
  });

  it("labels Hide dates / Hide tags switches and toggles them", async () => {
    const prefs = createBoardPrefs();
    mountSettings(prefs);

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
    expect(prefs.hideDates.get()).toBe(true);

    const tagsToggled = await agent.act({
      steps: [{ ref: hideTags!.ref, action: "setChecked", args: [true] }],
    });
    expect(tagsToggled.ok).toBe(true);
    expect(prefs.hideTags.get()).toBe(true);
  });

  it("changes card position and lane width from the segmented controls", () => {
    const prefs = createBoardPrefs();
    const handle = mountSettings(prefs);
    fireEvent.click(handle.element);

    expect(
      screen.getByRole("radiogroup", { name: "New cards position" }),
    ).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Lane width" })).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Top" }));
    fireEvent.click(screen.getByRole("radio", { name: "Wide" }));
    expect(prefs.newCardPosition.get()).toBe("prepend");
    expect(prefs.laneWidth.get()).toBe(320);

    fireEvent.click(screen.getByRole("radio", { name: "Bottom" }));
    fireEvent.click(screen.getByRole("radio", { name: "Narrow" }));
    expect(prefs.newCardPosition.get()).toBe("append");
    expect(prefs.laneWidth.get()).toBe(240);
  });
});
