/**
 * Agent snapshot seam for KanbanSettings naming: both display switches are
 * labelled, and setting one flips the board pref.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { useBoardPrefsStore } from "../store";
import { KanbanSettings } from "./KanbanSettings";

const agent = createAgent();

function live(label: string) {
  return agent
    .snapshot()
    .find((item) => item.label === label && !item.offPage);
}

describe("KanbanSettings agent snapshot", () => {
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
