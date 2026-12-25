import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createCommandService,
  defineCommands,
  type CommandDeclarationServices,
} from "@workspace/commands";
import { installViewServices, type ViewServices } from "@workspace/views";
import { useTemplateRecentsStore } from "../store";
import { templateCommandDeclarations } from "./commands";

const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

const commandService = createCommandService();
const testCommandServices: CommandDeclarationServices = {
  service: commandService,
  keybindings: { register: () => ({ dispose: () => {} }) },
};

describe("templates command palette step", () => {
  beforeEach(() => {
    installViewServices({
      endpoints: { queries: mockQueries() },
    } as unknown as ViewServices);
    useTemplateRecentsStore.getState().clearRecents();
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
