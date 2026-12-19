import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetWorkspaceLayout } from "./resetWorkspaceLayout";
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
    // The reset writes through the shared boot endpoint tables.
    createEndpointTables: () => ({ queries: mockQueries() }),
  };
});

describe("resetWorkspaceLayout", () => {
  beforeEach(() => {
    hostCall.mockReset();
  });

  it("drops the tab layout and keeps the rest of the workspace record", async () => {
    hostCall.mockImplementation((cmd: string) => {
      if (cmd === "get_workspace_snapshot") {
        return Promise.resolve({
          version: 1,
          tabs: { version: 2, root: {}, tabs: [] },
          pinnedCommands: ["editor:save"],
          commandRecents: ["editor:save", "unknown:command"],
          recentFiles: ["notes/a.md"],
        });
      }
      return Promise.resolve(undefined);
    });

    await resetWorkspaceLayout();

    expect(hostCall).toHaveBeenCalledWith("save_workspace_state", {
      immediate: true,
      snapshot: {
        version: 1,
        pinnedCommands: ["editor:save"],
        commandRecents: ["editor:save", "unknown:command"],
        recentFiles: ["notes/a.md"],
      },
    });
  });

  it("still writes a clean record when the existing one cannot be read", async () => {
    hostCall.mockImplementation((cmd: string) => {
      if (cmd === "get_workspace_snapshot") {
        return Promise.reject(new Error("no vault"));
      }
      return Promise.resolve(undefined);
    });

    await expect(resetWorkspaceLayout()).resolves.toBeUndefined();

    expect(hostCall).toHaveBeenCalledWith("save_workspace_state", {
      immediate: true,
      snapshot: { version: 1 },
    });
  });
});
