import { beforeEach, describe, expect, it, vi } from "vitest";
import { bulk, queries } from "@workspace/platform";

vi.mock("@workspace/platform", () => ({
  queries: {
    boot: vi.fn(),
  },
  bulk: {
    get_vault_tree: vi.fn(),
  },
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
  });

  it("warms boot and the tree through the generated seam before React mounts", async () => {
    vi.mocked(queries.boot).mockResolvedValue({
      ok: true,
      value: { vault_path: "/vaults/a" },
    } as never);
    vi.mocked(bulk.get_vault_tree).mockResolvedValue({
      ok: true,
      value: new Uint8Array([1, 2, 3]),
    } as never);

    await import("./earlyIpc");

    await expect(earlyIpc().bootPromise).resolves.toMatchObject({
      vault_path: "/vaults/a",
    });
    await expect(earlyIpc().treePromise).resolves.toBeInstanceOf(Uint8Array);
    expect(bulk.get_vault_tree).toHaveBeenCalledTimes(1);
  });

  it("skips the bulk read when no vault was booted", async () => {
    vi.mocked(queries.boot).mockResolvedValue({
      ok: true,
      value: { vault_path: null },
    } as never);

    await import("./earlyIpc");

    await expect(earlyIpc().bootPromise).resolves.toMatchObject({
      vault_path: null,
    });
    await expect(earlyIpc().treePromise).resolves.toBeNull();
    expect(bulk.get_vault_tree).not.toHaveBeenCalled();
  });
});
