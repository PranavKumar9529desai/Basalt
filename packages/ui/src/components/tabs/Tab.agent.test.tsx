/**
 * Agent snapshot seam for Tab naming: unique per-tab close/unpin labels in
 * the snapshot, and press round-trips through the raw agent factory.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { createAgent } from "../ui/agent";
import { Tab } from "./Tab";
import type { TabData } from "./types";

let approved = true;
const agent = createAgent({ allow: () => approved });

function tabData(overrides: Partial<TabData> = {}): TabData {
  return { id: "t1", title: "a.md", isActive: true, ...overrides };
}

describe("Tab agent snapshot", () => {
  afterEach(() => {
    cleanup();
    approved = true;
  });

  it("exposes a per-title close label and presses it", async () => {
    const onClose = vi.fn();
    render(<Tab tab={tabData()} onClose={onClose} />);

    const entry = agent
      .snapshot()
      .find((item) => item.label === 'Close tab "a.md"');
    expect(entry).toBeTruthy();
    expect(entry!.actions).toContain("press");

    const result = await agent.act({
      steps: [{ ref: entry!.ref, action: "press" }],
    });
    expect(result.ok).toBe(true);
    expect(onClose).toHaveBeenCalledWith("t1");
  });

  it("exposes a per-title unpin label on pinned tabs", () => {
    render(<Tab tab={tabData({ isPinned: true })} onPinToggle={vi.fn()} />);

    const labels = agent.snapshot().map((item) => item.label);
    expect(labels).toContain('Unpin tab "a.md"');
    expect(labels).not.toContain("Unpin tab");
    expect(labels).not.toContain("Close tab");
  });
});
