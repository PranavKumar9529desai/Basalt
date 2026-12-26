import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createCommandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import {
  createTemplatesPresentation,
  type TemplatesPresentation,
} from "../store";
import { templateCommandDeclarations } from "./commands";

const { hostCall } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return { hostCall };
});

const commandService = createCommandService();
const testCommandServices: CommandDeclarationServices = {
  service: commandService,
  keybindings: { register: () => ({ dispose: () => {} }) },
};

describe("templates command palette step", () => {
  let templates: TemplatesPresentation;

  beforeEach(() => {
    templates = createTemplatesPresentation({
      listTemplateNames: () =>
        hostCall("list_templates").then((value) => value as string[]),
      readTemplate: (name) =>
        hostCall("read_template", { name }).then((value) => value as string),
    });
    templates.recents.getState().clearRecents();
    vi.clearAllMocks();
    defineCommands(
      templateCommandDeclarations({ getPresentation: () => templates }),
      testCommandServices,
    );
  });

  afterEach(() => {
    templates.dispose();
  });

  it("registers templates:insert with getPaletteStep", () => {
    const step = commandService.getPaletteStep("templates:insert");
    expect(step).toBeDefined();
    expect(step?.id).toBe("templates:select");
    expect(step?.title).toBe("Templates");
  });

  it("recommends recent templates at the top of the list", async () => {
    vi.mocked(hostCall).mockResolvedValueOnce([
      "meeting.md",
      "daily.md",
      "bug.md",
    ]);
    templates.recents.getState().recordRecent("daily.md");

    const step = commandService.getPaletteStep("templates:insert");
    const items = await step!.loadItems();

    expect(items.map((i) => i.id)).toEqual([
      "daily.md",
      "bug.md",
      "meeting.md",
    ]);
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
