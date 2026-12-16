import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createVaultPaletteStep,
  listVaultsSortedByRecents,
  pickAndSetVault,
  switchVault,
} from "./vaultPaletteStep";
import { setAppRuntime } from "../actions/appRuntimeRef";
import { getTestWorkspace, resetTestWorkspace } from "./testUtils";

const invalidateRouteMock = vi.fn(async () => {});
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

const dialogMock = vi.hoisted(() => vi.fn());

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    createBrowserTransport: () => ({ advanceGeneration: () => 1 }),
    createEndpointTables: () => ({
      queries: mockQueries(),
      hostCommands: { open_vault_dialog: dialogMock },
      bulk: {},
    }),
  };
});

describe("vaultPaletteStep", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateRouteMock.mockClear();
    resetTestWorkspace();
    setAppRuntime({
      // The switch drains through the authority before swapping the session.
      app: { documentAuthority: { flushAll: async () => [] } } as never,
      workspace: getTestWorkspace(),
      vaultPath: "/vault",
      invalidateRoute: invalidateRouteMock,
      flush: async () => "clean",
      dispose: () => {},
    });
  });

  describe("listVaultsSortedByRecents", () => {
    it("sorts vaults descending by last_opened", async () => {
      vi.mocked(hostCall).mockResolvedValueOnce([
        {
          id: "v1",
          name: "Older Vault",
          path: "/path/older",
          last_opened: 100,
        },
        {
          id: "v2",
          name: "Recent Vault",
          path: "/path/recent",
          last_opened: 500,
        },
      ]);

      const sorted = await listVaultsSortedByRecents();
      expect(sorted.map((v) => v.id)).toEqual(["v2", "v1"]);
    });
  });

  describe("switchVault", () => {
    it("invokes set_vault and invalidates router", async () => {
      vi.mocked(hostCall).mockResolvedValueOnce({} as unknown);
      const ok = await switchVault("/path/to/vault");
      expect(ok).toBe(true);
      expect(hostCall).toHaveBeenCalledWith("set_vault", {
        path: "/path/to/vault",
      });
      expect(invalidateRouteMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("pickAndSetVault", () => {
    it("opens dialog and sets chosen vault", async () => {
      dialogMock.mockResolvedValueOnce({
        ok: true,
        value: "/chosen/vault",
      });
      vi.mocked(hostCall).mockResolvedValueOnce({} as unknown);

      const ok = await pickAndSetVault();
      expect(ok).toBe(true);
      expect(dialogMock).toHaveBeenCalledWith();
      expect(hostCall).toHaveBeenCalledWith("set_vault", {
        path: "/chosen/vault",
      });
      expect(invalidateRouteMock).toHaveBeenCalledTimes(1);
    });

    it("returns false if user cancels dialog", async () => {
      dialogMock.mockResolvedValueOnce({
        ok: true,
        value: null,
      });
      const ok = await pickAndSetVault();
      expect(ok).toBe(false);
      expect(invalidateRouteMock).not.toHaveBeenCalled();
    });

    it("surfaces a failed dialog instead of returning false", async () => {
      dialogMock.mockResolvedValueOnce({
        ok: false,
        error: {
          code: "internal",
          endpoint: "open_vault_dialog",
          message: "dialog exploded",
        },
      });

      await expect(pickAndSetVault()).rejects.toMatchObject({
        name: "TransportCallError",
        failure: { endpoint: "open_vault_dialog" },
      });
      expect(invalidateRouteMock).not.toHaveBeenCalled();
    });
  });

  describe("createVaultPaletteStep", () => {
    it("returns expected step with recent vaults and browse option", async () => {
      vi.mocked(hostCall).mockResolvedValueOnce([
        {
          id: "v1",
          name: "Personal",
          path: "/vaults/personal",
          last_opened: 1000,
        },
      ]);

      const step = createVaultPaletteStep();
      expect(step.id).toBe("vault:change");
      expect(step.title).toBe("Change Vault");

      const items = await step.loadItems();
      expect(items).toHaveLength(2);
      expect(items[0]).toMatchObject({
        id: "v1",
        name: "Personal",
        category: "/vaults/personal",
        isRecent: true,
      });
      expect(items[1]).toMatchObject({
        id: "vault:browse",
        name: "Open folder as vault…",
      });
    });
  });
});
