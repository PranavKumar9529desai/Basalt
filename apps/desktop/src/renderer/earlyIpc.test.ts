import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  consumeEarlyIpcHandoff,
  EARLY_IPC_HANDOFF_KEY,
} from "./shared/session/bootTransport";
const { bootMock, treeMock } = vi.hoisted(() => ({
  bootMock: vi.fn(),
  treeMock: vi.fn(),
}));

vi.mock("@workspace/platform", () => ({
  createBrowserTransport: () => ({ id: "boot-transport" }),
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

describe("early IPC", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    delete (window as unknown as Record<string, unknown>)
      .__BASALT_BOOT_TRANSPORT__;
    delete (window as unknown as Record<string, unknown>)[
      EARLY_IPC_HANDOFF_KEY
    ];
  });

  it("warms boot and the tree over one transport and hands off once", async () => {
    bootMock.mockResolvedValue({
      ok: true,
      value: { vault_path: "/vaults/a" },
    } as never);
    treeMock.mockResolvedValue({
      ok: true,
      value: new Uint8Array([1, 2, 3]),
    } as never);

    await import("./earlyIpc");
    const handoff = consumeEarlyIpcHandoff<{ vault_path: string | null }>();
    expect(handoff).not.toBeNull();
    expect(handoff?.transport).toBeDefined();
    expect(consumeEarlyIpcHandoff()).toBeNull();
    expect(EARLY_IPC_HANDOFF_KEY in window).toBe(false);

    await expect(handoff!.bootPromise).resolves.toMatchObject({
      vault_path: "/vaults/a",
    });
    await expect(handoff!.treePromise).resolves.toBeInstanceOf(Uint8Array);
    expect(treeMock).toHaveBeenCalledTimes(1);
  });

  it("skips the bulk read when no vault was booted", async () => {
    bootMock.mockResolvedValue({
      ok: true,
      value: { vault_path: null },
    } as never);

    await import("./earlyIpc");
    const handoff = consumeEarlyIpcHandoff<{ vault_path: string | null }>();
    expect(handoff).not.toBeNull();

    await expect(handoff!.bootPromise).resolves.toMatchObject({
      vault_path: null,
    });
    await expect(handoff!.treePromise).resolves.toBeNull();
    expect(treeMock).not.toHaveBeenCalled();
  });
});
