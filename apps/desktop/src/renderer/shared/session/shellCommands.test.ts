import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUpdateSnapshot } from "@workspace/platform";
import { createCommandService } from "@workspace/commands/pure";
import {
  createCommandDeclarationServices,
  createKeybindingService,
} from "@workspace/keybindings/pure";
import { signal } from "@workspace/utils/pure";
import { createContributionHost } from "../services/contributionHostInstance";
import {
  clearActiveBasaltHost,
  setActiveBasaltHost,
  type ActiveBasaltHost,
} from "./hostRef";
import { registerShellCommands } from "./shellCommands";

const mocks = vi.hoisted(() => ({
  createUntitledLeaf: vi.fn(),
  requestDeleteActiveOrSelected: vi.fn(),
}));

vi.mock("../actions/workspaceActions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../actions/workspaceActions")>()),
  createUntitledLeaf: mocks.createUntitledLeaf,
  requestDeleteActiveOrSelected: mocks.requestDeleteActiveOrSelected,
}));

function makeSnapshot(
  overrides: Partial<AppUpdateSnapshot> = {},
): AppUpdateSnapshot {
  return {
    status: "idle",
    currentVersion: "1.0.0",
    availableVersion: null,
    releaseDate: null,
    releaseNotes: null,
    releaseUrl: null,
    progress: null,
    error: null,
    autoCheckUpdates: true,
    canAutoInstall: true,
    supported: true,
    ...overrides,
  };
}

describe("registerShellCommands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    clearActiveBasaltHost();
  });

  it("registers shell commands and unregisters on dispose", () => {
    const commands = createCommandService();
    const keymap = createKeybindingService({ commands });
    const contributions = createContributionHost({
      commands: createCommandDeclarationServices(commands, keymap),
      registerView: () => ({ dispose: () => {} }),
      runPluginCommand: () => {},
    });

    const reg = registerShellCommands(contributions);

    expect(commands.hasCommand("app:new-file")).toBe(true);
    expect(commands.hasCommand("app:delete-file")).toBe(true);
    expect(keymap.bindingForCommand("app:new-file")?.key).toBe("CmdOrCtrl+N");
    expect(keymap.bindingForCommand("app:new-drawing")?.key).toBe(
      "CmdOrCtrl+Shift+D",
    );

    commands.execute("app:new-file");
    expect(mocks.createUntitledLeaf).toHaveBeenCalledWith("note");

    reg.dispose();
    expect(commands.hasCommand("app:new-file")).toBe(false);
    expect(keymap.bindingForCommand("app:new-file")).toBeUndefined();
    contributions.dispose();
    keymap.dispose();
    commands.dispose();
  });

  it("shows a host notice with the app:check-for-updates result", async () => {
    const cases: Array<{
      snapshot: AppUpdateSnapshot;
      expected: string;
    }> = [
      { snapshot: makeSnapshot(), expected: "Basalt is up to date" },
      {
        snapshot: makeSnapshot({
          status: "available",
          availableVersion: "2.2.0",
        }),
        expected: "Update v2.2.0 available",
      },
      {
        snapshot: makeSnapshot({ supported: false }),
        expected: "Updates unavailable in unpackaged builds",
      },
      {
        snapshot: makeSnapshot({
          status: "error",
          error: "GitHub is temporarily rate-limiting requests. Try again later.",
        }),
        expected:
          "GitHub is temporarily rate-limiting requests. Try again later.",
      },
    ];

    for (const testCase of cases) {
      const state = signal<AppUpdateSnapshot>(testCase.snapshot);
      const showHostNotice = vi.fn();
      const checkNow = vi.fn(async () => state.peek());
      const host = {
        updates: {
          state,
          getState: () => state.peek(),
          checkNow,
          download: async () => state.peek(),
          installOrOpenRelease: async () => state.peek(),
          setAutoCheckUpdates: async () => undefined,
        },
        overlayHost: { notices: { show: showHostNotice } },
      } as unknown as ActiveBasaltHost;
      setActiveBasaltHost(host);

      const commands = createCommandService();
      const keymap = createKeybindingService({ commands });
      const contributions = createContributionHost({
        commands: createCommandDeclarationServices(commands, keymap),
        registerView: () => ({ dispose: () => {} }),
        runPluginCommand: () => {},
      });
      const reg = registerShellCommands(contributions);
      try {
        commands.execute("app:check-for-updates");
        await vi.waitFor(() => {
          expect(showHostNotice).toHaveBeenCalledWith({
            message: testCase.expected,
            scope: "host",
          });
        });
        expect(checkNow).toHaveBeenCalledTimes(1);
      } finally {
        reg.dispose();
        contributions.dispose();
        keymap.dispose();
        commands.dispose();
        clearActiveBasaltHost();
      }
    }
  });
});
