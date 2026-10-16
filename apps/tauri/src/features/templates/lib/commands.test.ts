import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { commandService } from "@workspace/commands";
import { clearRecentTemplates, recordRecentTemplate } from "./recentTemplates";
import "./commands";
import "./templatePaletteStep";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

describe("templates command palette step", () => {
  beforeEach(() => {
    clearRecentTemplates();
    vi.clearAllMocks();
  });

  it("registers templates:insert with getPaletteStep", () => {
    const step = commandService.getPaletteStep("templates:insert");
    expect(step).toBeDefined();
    expect(step?.id).toBe("templates:select");
    expect(step?.title).toBe("Templates");
  });

  it("recommends recent templates at the top of the list", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(["meeting.md", "daily.md", "bug.md"]);
    recordRecentTemplate("daily.md");

    const step = commandService.getPaletteStep("templates:insert");
    const items = await step!.loadItems();

    expect(items.map((i) => i.id)).toEqual(["daily.md", "bug.md", "meeting.md"]);
    expect(items[0]).toMatchObject({
      id: "daily.md",
      name: "daily",
      category: "Recent",
      isRecent: true,
    });
    expect(items[1]).toMatchObject({
      id: "bug.md",
      name: "bug",
      category: undefined,
      isRecent: false,
    });
  });
});
