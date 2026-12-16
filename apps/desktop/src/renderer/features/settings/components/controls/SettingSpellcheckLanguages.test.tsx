import { fireEvent, render, screen } from "@testing-library/react";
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

import { SettingSpellcheckLanguages } from "./SettingSpellcheckLanguages";

describe("SettingSpellcheckLanguages", () => {
  it("names the filter input inside the open popover", async () => {
    render(<SettingSpellcheckLanguages value={[]} onValueChange={vi.fn()} />);

    const trigger = await screen.findByRole("button", {
      name: "Spellcheck languages",
    });
    fireEvent.click(trigger);

    expect(
      await screen.findByLabelText("Filter spellcheck languages"),
    ).toBeTruthy();
    expect(screen.getByLabelText("Use en-US for spellcheck")).toBeTruthy();
    expect(screen.getByLabelText("Use de-DE for spellcheck")).toBeTruthy();
  });
});
