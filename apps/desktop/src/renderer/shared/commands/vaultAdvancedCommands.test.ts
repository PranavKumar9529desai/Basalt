import { declareForTest } from "./testUtils";
import { commandService } from "@workspace/commands";
import { TransportCallError, createEndpointTables } from "@workspace/platform";
import { installViewServices, type ViewServices } from "@workspace/views";
import { ViewRegistry } from "../app/ViewRegistry";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVaultTreeStore } from "../../features/vault";
import {
  clearTestWorkspace,
  openTabForTest,
  resetEmptyTestWorkspace,
} from "./testUtils";
import { vaultAdvancedCommandDeclarations } from "./vaultAdvancedCommands";
import { activePath, note, openActiveNote } from "./testUtils";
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

const revealMock = vi.hoisted(() => vi.fn());
const openPathMock = vi.hoisted(() => vi.fn());
const clipboardWriteMock = vi.hoisted(() => vi.fn());

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    createClipboard: () => ({
      writeText: clipboardWriteMock,
      readText: async () => "",
      readPayload: async () => ({ html: null, plain: "", sourceUrl: null, formats: [], truncated: false }),
      writeHtml: async () => {},
      readImage: async () => null,
      writeImage: async () => {},
    }),
    createBrowserTransport: () => ({}),
    createEndpointTables: () => ({
      queries: mockQueries(),
      hostCommands: {
        host_reveal_in_folder: revealMock,
        host_open_path: openPathMock,
        open_in_system: vi.fn(async () => ({ ok: true, value: undefined })),
      },
      bulk: {
        get_vault_tree: vi.fn().mockResolvedValue({ ok: true, value: new Uint8Array(0) }),
        get_graph: vi.fn().mockResolvedValue({ ok: true, value: new Uint8Array(0) }),
      },
    }),
  };
});

const ACTIVE_NOTE = "projects/Alpha.md";
const DUPLICATE_PATH = "projects/Alpha 1.md";
const SOURCE_BODY = "# Alpha\n\nbody";
const NOTE_PATHS = [ACTIVE_NOTE, "projects/Beta.md", "archive/Old.md"];

const activeNoteCommands = [
  "file:duplicate",
  "file:reveal-in-system",
  "file:open-in-default-app",
  "file:copy-basalt-uri",
];

describe("vault advanced commands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installViewServices({
      endpoints: createEndpointTables({} as never),
    } as unknown as ViewServices);
    const runtime = getAppRuntime();
    if (runtime) {
      const views = new ViewRegistry();
      views.register({
        type: "markdown",
        name: "Markdown",
        component: () => null,
        extensions: [".md"],
        dataMode: "text",
      });
      (runtime.app as { views: ViewRegistry }).views = views;
    }
    revealMock.mockResolvedValue({
      ok: true,
      value: undefined,
    });
    openPathMock.mockResolvedValue({
      ok: true,
      value: undefined,
    });
    resetEmptyTestWorkspace();
    const freshRuntime = getAppRuntime();
    if (freshRuntime) {
      const views = new ViewRegistry();
      views.register({
        type: "markdown",
        name: "Markdown",
        component: () => null,
        extensions: [".md"],
        dataMode: "text",
      });
      (freshRuntime.app as { views: ViewRegistry }).views = views;
    }
    useVaultTreeStore.getState().reset();
    useVaultTreeStore.getState().setTreeNodes(NOTE_PATHS.map(note));
    vi.mocked(hostCall).mockImplementation(async (cmd: string) => {
      if (cmd === "classify_entry") {
        return { document: "markdown", content: "text" };
      }
      if (cmd === "read_file") {
        return SOURCE_BODY;
      }
      return undefined;
    });
    declareForTest(vaultAdvancedCommandDeclarations());
  });

  afterEach(() => {
    clearTestWorkspace();
  });

  it("hides active-note commands until a note is open", () => {
    for (const id of activeNoteCommands) {
      expect(commandService.isAvailable(id), id).toBe(false);
    }
    openActiveNote();
    for (const id of activeNoteCommands) {
      expect(commandService.isAvailable(id), id).toBe(true);
    }
  });

  it("hides the random-note command until the vault has notes", () => {
    useVaultTreeStore.getState().setTreeNodes([]);
    expect(commandService.isAvailable("file:open-random-note")).toBe(false);
    useVaultTreeStore.getState().setTreeNodes(NOTE_PATHS.map(note));
    expect(commandService.isAvailable("file:open-random-note")).toBe(true);
  });

  it("file:duplicate copies the active note through the canonical write path and opens the copy", async () => {
    openActiveNote();

    expect(commandService.execute("file:duplicate")).toBe(true);
    await vi.waitFor(() =>
      expect(hostCall).toHaveBeenCalledWith("read_file", { path: ACTIVE_NOTE }),
    );
    await vi.waitFor(() =>
      expect(hostCall).toHaveBeenCalledWith("save_note", {
        path: DUPLICATE_PATH,
        content: SOURCE_BODY,
      }),
    );
    await vi.waitFor(() => expect(activePath()).toBe(DUPLICATE_PATH));
  });

  it("file:duplicate numbers past copies that already exist", async () => {
    openActiveNote();
    useVaultTreeStore
      .getState()
      .setTreeNodes([
        ...NOTE_PATHS.map(note),
        note(DUPLICATE_PATH),
        note("projects/Alpha 2.md"),
      ]);

    expect(commandService.execute("file:duplicate")).toBe(true);
    await vi.waitFor(() =>
      expect(hostCall).toHaveBeenCalledWith("save_note", {
        path: "projects/Alpha 3.md",
        content: SOURCE_BODY,
      }),
    );
  });

  it("file:duplicate does not duplicate a non-note active tab", async () => {
    openTabForTest({
      path: "assets/photo.png",
      title: "photo.png",
      viewType: "image",
    });

    expect(commandService.execute("file:duplicate")).toBe(true);
    await Promise.resolve();

    expect(hostCall).not.toHaveBeenCalled();
    expect(activePath()).toBe("assets/photo.png");
  });

  it("file:reveal-in-system reveals the active note in the OS file manager", async () => {
    openActiveNote();

    expect(commandService.execute("file:reveal-in-system")).toBe(true);
    await vi.waitFor(() =>
      expect(revealMock).toHaveBeenCalledWith({
        path: "/vault/projects/Alpha.md",
      }),
    );
  });

  it("file:open-in-default-app opens the active note with the OS default app", async () => {
    openActiveNote();

    expect(commandService.execute("file:open-in-default-app")).toBe(true);
    await vi.waitFor(() =>
      expect(openPathMock).toHaveBeenCalledWith({
        path: "/vault/projects/Alpha.md",
      }),
    );
  });

  it("reports a failed reveal as a typed failure", async () => {
    openActiveNote();
    revealMock.mockResolvedValueOnce({
      ok: false,
      error: {
        code: "internal",
        endpoint: "host_reveal_in_folder",
        message: "reveal exploded",
      },
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(commandService.execute("file:reveal-in-system")).toBe(true);
      await vi.waitFor(() =>
        expect(
          error.mock.calls.some((call) => call[1] instanceof TransportCallError),
        ).toBe(true),
      );
    } finally {
      error.mockRestore();
    }
  });

  it("file:open-random-note opens a note from the vault", async () => {
    expect(commandService.execute("file:open-random-note")).toBe(true);
    await vi.waitFor(() => expect(NOTE_PATHS).toContain(activePath()));
  });

  it("file:copy-basalt-uri copies the canonical Basalt URI of the active note", async () => {
    openActiveNote();

    expect(commandService.execute("file:copy-basalt-uri")).toBe(true);
    await vi.waitFor(() =>
      expect(clipboardWriteMock).toHaveBeenCalledWith(
        "basalt://note/projects/Alpha.md",
      ),
    );
  });
});
