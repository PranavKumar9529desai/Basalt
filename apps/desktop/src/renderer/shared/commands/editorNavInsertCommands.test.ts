import { declareForTest, testCommandService as commandService } from "./testUtils";
import { EditorView } from "@codemirror/view";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEndpointTables } from "@workspace/platform";
import { installViewServices, type ViewServices } from "@workspace/views/contracts";
import { getEditorControllerRegistry } from "../../features/editor";
import { bindSettingsClient, getSetting } from "../../features/settings";
import { EventBus, SettingsClient } from "../app";
import { resetTestWorkspace, unregisterTestEditor } from "./testUtils";
import { editorNavInsertCommandDeclarations } from "./editorNavInsertCommands";
import { mountActiveEditor } from "./testUtils";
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

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
    createBrowserTransport: () =>
      ({
        send: async () => ({ ok: true, value: undefined }),
        sendBinary: async () => ({ ok: true, value: new Uint8Array() }),
        sendBytes: async () => ({ ok: true, value: undefined }),
        attachPort: () => {},
        shutdown: () => {},
        advanceGeneration: () => 0,
        adoptGeneration: () => {},
        snapshotGeneration: () => 0,
        pendingCount: 0,
        droppedFrames: 0,
      }) as never,
  };
});

if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

const LEAF_ID = "editor-nav-test-leaf";

describe("editor navigation and insertion commands", () => {
  let view: EditorView;
  let unbindSettings: (() => void) | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    const transport = {
      send: async (command: string, args?: unknown) => ({
        ok: true as const,
        value: await hostCall(command, args),
      }),
      sendBinary: async () => ({ ok: true as const, value: new Uint8Array() }),
      sendBytes: async () => ({ ok: true as const, value: undefined }),
      attachPort: () => {},
      shutdown: () => {},
      advanceGeneration: () => 0,
      adoptGeneration: () => {},
      snapshotGeneration: () => 0,
      pendingCount: 0,
      droppedFrames: 0,
    } as never;
    unbindSettings = bindSettingsClient(
      new SettingsClient(transport, new EventBus()),
    );
    installViewServices({
      endpoints: createEndpointTables(transport),
    } as unknown as ViewServices);
    declareForTest(editorNavInsertCommandDeclarations());
    view = mountActiveEditor("# Alpha\n\ntext\n## Beta section\nmore", LEAF_ID);
  });

  afterEach(() => {
    unbindSettings?.();
    unbindSettings = undefined;
    vi.useRealTimers();
    getEditorControllerRegistry()!.unregister(LEAF_ID);
    view.destroy();
    document.body.innerHTML = "";
    resetTestWorkspace();
  });

  it("editor:jump-to-heading offers the active note's headings and jumps to the chosen one", async () => {
    const step = commandService.getPaletteStep("editor:jump-to-heading");
    expect(step?.title).toBe("Jump to heading");
    const options = await step!.loadItems();
    expect(options.map((option) => option.name)).toEqual([
      "Alpha",
      "Beta section",
    ]);

    options[1].onSelect();
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe(
      "## Beta section",
    );
  });

  it("editor:jump-to-heading lists headings far below the initial viewport", async () => {
    getEditorControllerRegistry()!.unregister(LEAF_ID);
    view.destroy();
    const filler = Array.from({ length: 2000 }, (_, i) => `line ${i}`).join(
      "\n",
    );
    view = mountActiveEditor(`# Alpha\n${filler}\n## Deep heading`, LEAF_ID);

    const options = await commandService
      .getPaletteStep("editor:jump-to-heading")!
      .loadItems();
    expect(options.map((option) => option.name)).toContain("Deep heading");
  });

  it("editor:jump-to-heading is unavailable when the active note has no headings", () => {
    getEditorControllerRegistry()!.unregister(LEAF_ID);
    view.destroy();
    view = mountActiveEditor("just a paragraph", LEAF_ID);

    expect(commandService.isAvailable("editor:jump-to-heading")).toBe(false);
    expect(
      commandService.getPaletteStep("editor:jump-to-heading"),
    ).toBeUndefined();
  });

  it("editor:insert-date inserts the local date at the cursor", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 7, 15, 5));
    getEditorControllerRegistry()!.unregister(LEAF_ID);
    view.destroy();
    view = mountActiveEditor("# Alpha\n\n", LEAF_ID);
    view.dispatch({ selection: { anchor: 9 } });

    expect(commandService.execute("editor:insert-date")).toBe(true);
    expect(view.state.doc.toString()).toBe("# Alpha\n\n2026-06-07");
  });

  it("editor:insert-time inserts the local time at the cursor", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 5, 7, 15, 5));
    getEditorControllerRegistry()!.unregister(LEAF_ID);
    view.destroy();
    view = mountActiveEditor("# Alpha\n\n", LEAF_ID);
    view.dispatch({ selection: { anchor: 9 } });

    expect(commandService.execute("editor:insert-time")).toBe(true);
    expect(view.state.doc.toString()).toBe("# Alpha\n\n15:05");
  });

  it("insert commands are unavailable without an active editor", () => {
    unregisterTestEditor(LEAF_ID);

    expect(commandService.isAvailable("editor:insert-date")).toBe(false);
    expect(commandService.execute("editor:insert-date")).toBe(false);
    expect(view.state.doc.toString()).toBe(
      "# Alpha\n\ntext\n## Beta section\nmore",
    );
  });

  it("editor:toggle-readable-line-length toggles the canonical setting and persists it", () => {
    const before = getSetting("readableLineLength");

    expect(commandService.execute("editor:toggle-readable-line-length")).toBe(
      true,
    );
    expect(getSetting("readableLineLength")).toBe(!before);
    expect(hostCall).toHaveBeenCalledWith("set_setting", {
      key: "readableLineLength",
      value: !before,
    });

    commandService.execute("editor:toggle-readable-line-length");
    expect(getSetting("readableLineLength")).toBe(before);
  });

  it("editor:toggle-spellcheck toggles the canonical setting and persists it", () => {
    const before = getSetting("spellcheck");

    expect(commandService.execute("editor:toggle-spellcheck")).toBe(true);
    expect(getSetting("spellcheck")).toBe(!before);
    expect(hostCall).toHaveBeenCalledWith("set_setting", {
      key: "spellcheck",
      value: !before,
    });

    commandService.execute("editor:toggle-spellcheck");
    expect(getSetting("spellcheck")).toBe(before);
  });
});
