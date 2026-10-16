import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTemplatePaletteStep } from "./templatePaletteStep";
import { listTemplateNames } from "./templateNames";
import { getRecentTemplates } from "./recentTemplates";
import { insertTemplate } from "./commands";

vi.mock("./templateNames", () => ({
  listTemplateNames: vi.fn(),
}));

vi.mock("./recentTemplates", () => ({
  getRecentTemplates: vi.fn(),
  recordRecentTemplate: vi.fn(),
}));

vi.mock("./commands", () => ({
  insertTemplate: vi.fn(),
}));

describe("createTemplatePaletteStep", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a step descriptor with expected metadata", () => {
    const step = createTemplatePaletteStep();
    expect(step.id).toBe("templates:select");
    expect(step.title).toBe("Templates");
    expect(step.placeholder).toBe("Select a template to insert...");
  });

  it("orders recent templates first, followed by remaining alphabetically", async () => {
    vi.mocked(listTemplateNames).mockResolvedValueOnce([
      "zebra.md",
      "meeting.md",
      "daily.md",
      "alpha.md",
    ]);
    vi.mocked(getRecentTemplates).mockReturnValue(["daily.md", "zebra.md"]);

    const step = createTemplatePaletteStep();
    const items = await step.loadItems();

    expect(items.map((i) => i.id)).toEqual([
      "daily.md",
      "zebra.md",
      "alpha.md",
      "meeting.md",
    ]);

    expect(items[0]).toMatchObject({
      id: "daily.md",
      name: "daily",
      category: "Recent",
      isRecent: true,
    });
    expect(items[1]).toMatchObject({
      id: "zebra.md",
      name: "zebra",
      category: "Recent",
      isRecent: true,
    });
    expect(items[2]).toMatchObject({
      id: "alpha.md",
      name: "alpha",
      category: undefined,
      isRecent: false,
    });

    items[0]?.onSelect();
    expect(insertTemplate).toHaveBeenCalledWith("daily.md");
  });
});
