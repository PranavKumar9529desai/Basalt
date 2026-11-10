import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@workspace/platform";

import { resetWorkspaceLayout } from "./resetWorkspaceLayout";

vi.mock("@workspace/platform", () => ({
  invoke: vi.fn(),
}));

const invokeMock = vi.mocked(invoke);

describe("resetWorkspaceLayout", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("drops the tab layout and keeps the rest of the workspace record", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_workspace_snapshot") {
        return Promise.resolve({
          version: 1,
          tabs: { version: 2, root: {}, tabs: [] },
          pinnedCommands: ["editor:save"],
          recentFiles: ["notes/a.md"],
        });
      }
      return Promise.resolve(undefined);
    });

    await resetWorkspaceLayout();

    expect(invokeMock).toHaveBeenCalledWith("save_workspace_snapshot", {
      immediate: true,
      snapshot: {
        version: 1,
        pinnedCommands: ["editor:save"],
        recentFiles: ["notes/a.md"],
      },
    });
  });

  it("still writes a clean record when the existing one cannot be read", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_workspace_snapshot") {
        return Promise.reject(new Error("no vault"));
      }
      return Promise.resolve(undefined);
    });

    await expect(resetWorkspaceLayout()).resolves.toBeUndefined();

    expect(invokeMock).toHaveBeenCalledWith("save_workspace_snapshot", {
      immediate: true,
      snapshot: { version: 1 },
    });
  });
});
