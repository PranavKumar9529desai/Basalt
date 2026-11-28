import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@workspace/platform";
import {
  commandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import { useTemplatePickerStore } from "../store";
import { templateCommandDeclarations } from "./commands";

const testCommandServices: CommandDeclarationServices = {
  service: commandService,
  keybindings: { register: () => ({ dispose: () => {} }) },
};

vi.mock("@workspace/platform", () => ({
  invoke: vi.fn(),
}));

describe("templates command palette step", () => {
  beforeEach(() => {
    useTemplatePickerStore.getState().clearRecents();
    vi.clearAllMocks();
    defineCommands(templateCommandDeclarations(), testCommandServices);
  });

  it("registers templates:insert with getPaletteStep", () => {
    const step = commandService.getPaletteStep("templates:insert");
    expect(step).toBeDefined();
    expect(step?.id).toBe("templates:select");
    expect(step?.title).toBe("Templates");
  });

  it("recommends recent templates at the top of the list", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(["meeting.md", "daily.md", "bug.md"]);
    useTemplatePickerStore.getState().recordRecent("daily.md");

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
