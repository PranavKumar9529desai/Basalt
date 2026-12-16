import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  EditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "../../features/editor";
import {
  switchVaultOrchestrated,
  takePendingBoot,
  useVaultSwitchStore,
} from "./vaultSwitch";
import { setAppRuntime } from "../actions/appRuntimeRef";
import { getTestWorkspace, resetTestWorkspace } from "../commands/testUtils";

const flushMock = vi.fn<
  (options?: { forceHarvest?: boolean }) => Promise<
    "clean" | "written" | "failed"
  >
>(async () => "clean");
import { WorkingCopyRegistry } from "@workspace/views";

const editorControllerRegistry = new EditorControllerRegistry();
const workingCopyRegistry = new WorkingCopyRegistry();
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

const advanceMock = vi.hoisted(() => vi.fn(() => 1));

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    createBrowserTransport: () => ({ advanceGeneration: advanceMock }),
    createEndpointTables: () => ({
      queries: mockQueries(),
      hostCommands: {},
      bulk: {},
    }),
  };
});

describe("switchVaultOrchestrated", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    takePendingBoot();
    flushMock.mockReset().mockResolvedValue("clean");
    resetTestWorkspace();
    setEditorControllerRegistryForTest(editorControllerRegistry);
    setAppRuntime({
      app: {
        editorControllers: editorControllerRegistry,
        workingCopies: workingCopyRegistry,
      } as never,
      workspace: getTestWorkspace(),
      vaultPath: "/vault",
      flush: flushMock,
      dispose: () => {},
    });
    useVaultSwitchStore.setState({
      isSwitching: false,
      targetVaultPath: null,
      statusMessage: "",
      errorMessage: null,
    });
  });

  it("drains, swaps the session, then hydrates", async () => {
    const callOrder: string[] = [];

    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockImplementation(
      async () => {
        callOrder.push("flushAllDirty");
        return [];
      },
    );
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockImplementation(
      async () => {
        callOrder.push("flushWorkingCopies");
        return [];
      },
    );
    flushMock.mockImplementation(async () => {
      callOrder.push("flushWorkspace");
      return "clean";
    });
    vi.mocked(hostCall).mockImplementation(async (cmd) => {
      if (cmd === "set_vault") {
        callOrder.push("set_vault");
        expect(useVaultSwitchStore.getState().isSwitching).toBe(true);
        expect(useVaultSwitchStore.getState().targetVaultPath).toBe(
          "/new/vault",
        );
        return { vault_path: "/new/vault" } as never;
      }
      return {} as never;
    });

    const ok = await switchVaultOrchestrated("/new/vault", async () => {
      callOrder.push("invalidate");
    });

    expect(ok).toBe(true);
    expect(flushMock).toHaveBeenCalledWith({ forceHarvest: true });
    // The set_vault payload is stashed for the loader, so the switch costs
    // no second boot query; taking it clears the stash.
    expect(takePendingBoot()?.vault_path).toBe("/new/vault");
    expect(takePendingBoot()).toBeNull();
    expect(callOrder).toContain("flushAllDirty");
    expect(callOrder).toContain("flushWorkingCopies");
    expect(callOrder.indexOf("flushAllDirty")).toBeLessThan(
      callOrder.indexOf("flushWorkspace"),
    );
    expect(callOrder.indexOf("flushWorkingCopies")).toBeLessThan(
      callOrder.indexOf("flushWorkspace"),
    );
    expect(callOrder).toContain("set_vault");
    expect(callOrder).toContain("invalidate");
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });

  it("reports failure and skips hydration when set_vault rejects", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue([]);
    flushMock.mockResolvedValue("clean");
    vi.mocked(hostCall).mockRejectedValue(new Error("directory not found"));
    const setStatus = vi.fn();
    editorControllerRegistry.register("pane-status", {
      io: { setStatus },
    } as never);

    try {
      const invalidate = vi.fn();
      const ok = await switchVaultOrchestrated("/bad/vault", invalidate);

      expect(ok).toBe(false);
      expect(invalidate).not.toHaveBeenCalled();
      expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
      // The failure is retained after the curtain drops and shown on the
      // editor status line — it does not vanish with `finishSwitch`.
      expect(useVaultSwitchStore.getState().errorMessage).toContain(
        "directory not found",
      );
      expect(setStatus).toHaveBeenCalledWith(
        expect.stringContaining("directory not found"),
      );
    } finally {
      editorControllerRegistry.unregister("pane-status");
    }
  });

  it("clears a retained switch error on dismiss and on the next successful switch", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue([]);
    flushMock.mockResolvedValue("clean");
    vi.mocked(hostCall).mockRejectedValue(new Error("directory not found"));

    expect(await switchVaultOrchestrated("/bad/vault", vi.fn())).toBe(false);
    expect(useVaultSwitchStore.getState().errorMessage).toContain(
      "directory not found",
    );

    useVaultSwitchStore.getState().dismissError();
    expect(useVaultSwitchStore.getState().errorMessage).toBeNull();

    expect(await switchVaultOrchestrated("/bad/vault", vi.fn())).toBe(false);
    expect(useVaultSwitchStore.getState().errorMessage).not.toBeNull();

    vi.mocked(hostCall).mockResolvedValue({ vault_path: "/new/vault" } as never);
    expect(await switchVaultOrchestrated("/new/vault", async () => {})).toBe(
      true,
    );
    expect(useVaultSwitchStore.getState().errorMessage).toBeNull();
  });

  it("never swaps the session when the pre-drain flush fails", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockRejectedValue(
      new Error("disk full"),
    );

    const ok = await switchVaultOrchestrated("/new/vault", vi.fn());

    expect(ok).toBe(false);
    expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });

  it("never swaps the session when editors still report dirty paths", async () => {
    // A failed save does not throw; the still-dirty verdict is the failure
    // signal and aborts the switch instead of being discarded.
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue([
      "notes/a.md",
    ]);
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockResolvedValue([]);

    const ok = await switchVaultOrchestrated("/new/vault", vi.fn());

    expect(ok).toBe(false);
    expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });

  it("never swaps the session when a working copy still reports dirty", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue([]);
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockResolvedValue([
      "canvas.canvas",
    ]);

    const ok = await switchVaultOrchestrated("/new/vault", vi.fn());

    expect(ok).toBe(false);
    expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
  });

  it("never swaps the session when the workspace flush verdict is failed", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue([]);
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockResolvedValue([]);
    flushMock.mockResolvedValue("failed");

    const ok = await switchVaultOrchestrated("/new/vault", vi.fn());

    expect(ok).toBe(false);
    expect(vi.mocked(hostCall)).not.toHaveBeenCalled();
  });

  it("advances the generation before the session swap", async () => {
    const order: string[] = [];
    advanceMock.mockImplementation(() => {
      order.push("advance");
      return 2;
    });
    hostCall.mockImplementation(async (cmd: string) => {
      if (cmd === "set_vault") order.push("set_vault");
      return {} as never;
    });
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue([]);
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockResolvedValue([]);
    flushMock.mockResolvedValue("clean");

    await switchVaultOrchestrated("/new/vault", async () => {});

    expect(order).toEqual(["advance", "set_vault"]);
  });

  it("drains dirty documents before advancing the generation (no spurious stale_generation abort)", async () => {
    const order: string[] = [];
    advanceMock.mockImplementation(() => {
      order.push("advance");
      return 2;
    });
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockImplementation(
      async () => {
        order.push("flushEditors");
        return [];
      },
    );
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockImplementation(
      async () => {
        order.push("flushWorkingCopies");
        return [];
      },
    );
    flushMock.mockImplementation(async () => {
      order.push("flushWorkspace");
      return "clean";
    });
    vi.mocked(hostCall).mockImplementation(async (cmd: string) => {
      if (cmd === "set_vault") order.push("set_vault");
      return { vault_path: "/new/vault" } as never;
    });

    const ok = await switchVaultOrchestrated("/new/vault", async () => {});

    expect(ok).toBe(true);
    expect(order.indexOf("flushEditors")).toBeLessThan(order.indexOf("advance"));
    expect(order.indexOf("flushWorkingCopies")).toBeLessThan(
      order.indexOf("advance"),
    );
    expect(order.indexOf("flushWorkspace")).toBeLessThan(order.indexOf("advance"));
    expect(order.indexOf("advance")).toBeLessThan(order.indexOf("set_vault"));
  });

  it("re-checks still-dirty paths with a second drain before aborting", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty")
      .mockResolvedValueOnce(["notes/a.md"])
      .mockResolvedValue([]);
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockResolvedValue([]);
    flushMock.mockResolvedValue("clean");
    vi.mocked(hostCall).mockResolvedValue({
      vault_path: "/new/vault",
    } as never);

    const ok = await switchVaultOrchestrated("/new/vault", async () => {});

    expect(ok).toBe(true);
    expect(vi.mocked(hostCall)).toHaveBeenCalledWith("set_vault", {
      path: "/new/vault",
    });
  });

  it("ignores a second switch while one is in flight", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue([]);
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockResolvedValue([]);
    flushMock.mockResolvedValue("clean");
    const gate = Promise.withResolvers<unknown>();
    vi.mocked(hostCall).mockImplementation(() => gate.promise as never);

    const first = switchVaultOrchestrated("/a", async () => {});
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    const second = await switchVaultOrchestrated("/b", async () => {});
    expect(second).toBe(false);
    // Only the first switch ever reached the backend.
    expect(vi.mocked(hostCall)).toHaveBeenCalledTimes(1);

    gate.resolve({});
    expect(await first).toBe(true);
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });
});
