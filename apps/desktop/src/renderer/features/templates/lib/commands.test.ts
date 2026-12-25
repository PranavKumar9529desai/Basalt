import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createCommandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import { configureTemplatePorts } from "./templatePorts";
import { useTemplateRecentsStore } from "../store";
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
  beforeEach(() => {
    configureTemplatePorts({
      listTemplateNames: () =>
        hostCall("list_templates").then((value) => value as string[]),
      readTemplate: (name) =>
        hostCall("read_template", { name }).then((value) => value as string),
    });
    useTemplateRecentsStore.getState().clearRecents();
    vi.clearAllMocks();
    defineCommands(templateCommandDeclarations(), testCommandServices);
  });

  afterEach(() => {
    configureTemplatePorts(null);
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
    useTemplateRecentsStore.getState().recordRecent("daily.md");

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
