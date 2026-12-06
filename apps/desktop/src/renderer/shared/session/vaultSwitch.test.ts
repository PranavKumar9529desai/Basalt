import { describe, it, expect, vi, beforeEach } from "vitest";
import { advanceGeneration } from "@workspace/platform";
import { editorControllerRegistry } from "../../features/editor";
import { flushWorkspaceSaveNow } from "../services/workspacePersistence";
import { switchVaultOrchestrated, useVaultSwitchStore } from "./vaultSwitch";
import { workingCopyRegistry } from "@workspace/views";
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
    advanceGeneration: vi.fn(() => 1),
    queries: mockQueries(),
  };
});

vi.mock("../services/workspacePersistence", () => ({
  flushWorkspaceSaveNow: vi.fn(),
  workspacePersistence: {
    pause: vi.fn(),
    resume: vi.fn(),
  },
}));

describe("switchVaultOrchestrated", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useVaultSwitchStore.setState({
      isSwitching: false,
      targetVaultPath: null,
      statusMessage: "",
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
    vi.mocked(flushWorkspaceSaveNow).mockImplementation(async () => {
      callOrder.push("flushWorkspaceSaveNow");
      return { status: "durable", revision: 1 };
    });
    vi.mocked(hostCall).mockImplementation(async (cmd) => {
      if (cmd === "set_vault") {
        callOrder.push("set_vault");
        expect(useVaultSwitchStore.getState().isSwitching).toBe(true);
        expect(useVaultSwitchStore.getState().targetVaultPath).toBe(
          "/new/vault",
        );
      }
      return {} as never;
    });

    const ok = await switchVaultOrchestrated("/new/vault", async () => {
      callOrder.push("invalidate");
    });

    expect(ok).toBe(true);
    expect(callOrder).toContain("flushAllDirty");
    expect(callOrder).toContain("flushWorkingCopies");
    expect(callOrder.indexOf("flushAllDirty")).toBeLessThan(
      callOrder.indexOf("flushWorkspaceSaveNow"),
    );
    expect(callOrder.indexOf("flushWorkingCopies")).toBeLessThan(
      callOrder.indexOf("flushWorkspaceSaveNow"),
    );
    expect(callOrder).toContain("set_vault");
    expect(callOrder).toContain("invalidate");
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
  });

  it("reports failure and skips hydration when set_vault rejects", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue([]);
    vi.mocked(flushWorkspaceSaveNow).mockResolvedValue({
      status: "durable",
      revision: 1,
    });
    vi.mocked(hostCall).mockRejectedValue(new Error("directory not found"));

    const invalidate = vi.fn();
    const ok = await switchVaultOrchestrated("/bad/vault", invalidate);

    expect(ok).toBe(false);
    expect(invalidate).not.toHaveBeenCalled();
    expect(useVaultSwitchStore.getState().isSwitching).toBe(false);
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

  it("advances the generation before the session swap", async () => {
    const order: string[] = [];
    vi.mocked(advanceGeneration).mockImplementation(() => {
      order.push("advance");
      return 2;
    });
    hostCall.mockImplementation(async (cmd: string) => {
      if (cmd === "set_vault") order.push("set_vault");
      return {} as never;
    });
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue([]);
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockResolvedValue([]);
    vi.mocked(flushWorkspaceSaveNow).mockResolvedValue({
      status: "durable",
      revision: 1,
    });

    await switchVaultOrchestrated("/new/vault", async () => {});

    expect(order).toEqual(["advance", "set_vault"]);
  });

  it("ignores a second switch while one is in flight", async () => {
    vi.spyOn(editorControllerRegistry, "flushAllDirty").mockResolvedValue([]);
    vi.spyOn(workingCopyRegistry, "flushAllDirty").mockResolvedValue([]);
    vi.mocked(flushWorkspaceSaveNow).mockResolvedValue({
      status: "durable",
      revision: 1,
    });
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
