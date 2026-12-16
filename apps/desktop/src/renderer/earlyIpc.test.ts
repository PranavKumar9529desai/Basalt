import { beforeEach, describe, expect, it, vi } from "vitest";
const { bootMock, treeMock } = vi.hoisted(() => ({
  bootMock: vi.fn(),
  treeMock: vi.fn(),
}));

vi.mock("@workspace/platform", () => ({
  createBrowserTransport: () => ({}),
  createEndpointTables: () => ({
    queries: { boot: bootMock },
    bulk: { get_vault_tree: treeMock },
    hostCommands: {},
  }),
  expectSuccess: (outcome: { ok: boolean; value?: unknown; error?: unknown }) => {
    if (!outcome.ok) throw outcome.error;
    return outcome.value;
  },
}));

interface EarlyIpc {
  bootPromise: Promise<{ vault_path: string | null } | null>;
  treePromise: Promise<ArrayBuffer | ArrayBufferView | null>;
}

function earlyIpc(): EarlyIpc {
  return (
    window as unknown as {
      __BASALT_EARLY_IPC__: EarlyIpc;
    }
  ).__BASALT_EARLY_IPC__;
}

describe("early IPC", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    delete (window as unknown as Record<string, unknown>)
      .__BASALT_BOOT_TRANSPORT__;
    delete (window as unknown as Record<string, unknown>).__BASALT_EARLY_IPC__;
  });

  it("warms boot and the tree through the generated seam before React mounts", async () => {
    bootMock.mockResolvedValue({
      ok: true,
      value: { vault_path: "/vaults/a" },
    } as never);
    treeMock.mockResolvedValue({
      ok: true,
      value: new Uint8Array([1, 2, 3]),
    } as never);

    await import("./earlyIpc");

    await expect(earlyIpc().bootPromise).resolves.toMatchObject({
      vault_path: "/vaults/a",
    });
    await expect(earlyIpc().treePromise).resolves.toBeInstanceOf(Uint8Array);
    expect(treeMock).toHaveBeenCalledTimes(1);
  });

  it("skips the bulk read when no vault was booted", async () => {
    bootMock.mockResolvedValue({
      ok: true,
      value: { vault_path: null },
    } as never);

    await import("./earlyIpc");

    await expect(earlyIpc().bootPromise).resolves.toMatchObject({
      vault_path: null,
    });
    await expect(earlyIpc().treePromise).resolves.toBeNull();
    expect(treeMock).not.toHaveBeenCalled();
  });
});
