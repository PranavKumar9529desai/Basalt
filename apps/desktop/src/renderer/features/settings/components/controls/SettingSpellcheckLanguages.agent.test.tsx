/**
 * Agent snapshot seam for spellcheck language naming: the trigger carries
 * the stable setting name (not the joined summary) and each language
 * checkbox is labelled per language.
 */
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@workspace/views", () => ({
  getViewEndpoints: () => ({}),
}));

vi.mock("@workspace/platform", () => ({
  createSpellcheck: () => ({
    getLanguages: async () => ({
      available: ["en-US", "de-DE"],
      active: ["en-US"],
    }),
    setLanguages: async (next: string[]) => next,
  }),
}));

import { createAgent } from "@workspace/ui/components/ui/agent";
import { SettingSpellcheckLanguages } from "./SettingSpellcheckLanguages";

const agent = createAgent();

describe("SettingSpellcheckLanguages agent snapshot", () => {
  it("names the trigger stably and labels each language checkbox", async () => {
    render(<SettingSpellcheckLanguages value={[]} onValueChange={vi.fn()} />);

    await vi.waitFor(() => {
      const ready = agent
        .snapshot()
        .find(
          (item) =>
            item.label === "Spellcheck languages" &&
            !item.offPage &&
            item.actions.includes("press"),
        );
      expect(ready).toBeTruthy();
    });
    const trigger = agent
      .snapshot()
      .find((item) => item.label === "Spellcheck languages" && !item.offPage)!;

    const opened = await agent.act({
      steps: [{ ref: trigger.ref, action: "press" }],
    });
    expect(opened.ok).toBe(true);

    const labels = agent
      .snapshot()
      .filter((item) => !item.offPage)
      .map((item) => item.label);
    expect(labels).toContain("Use en-US for spellcheck");
    expect(labels).toContain("Use de-DE for spellcheck");
  });
});
