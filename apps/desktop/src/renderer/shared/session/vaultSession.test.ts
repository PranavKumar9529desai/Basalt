import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installViewServices } from "@workspace/views";
import { clearAppRuntime } from "../actions/appRuntimeRef";
import {
  createNewVault,
  getDefaultVaultParent,
  pickAndSetVault,
  pickVaultParent,
  reindexVault,
  switchVaultTo,
} from "./vaultSession";

const { hostCall, mockQueries, dialogMock } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    dialogMock: vi.fn(),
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
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    createBrowserTransport: () => ({ advanceGeneration: vi.fn() }),
    createEndpointTables: () => ({
      queries: mockQueries(),
      hostCommands: { open_vault_dialog: dialogMock },
      bulk: {},
    }),
  };
});

describe("vaultSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installViewServices(null);
    clearAppRuntime();
  });

  afterEach(() => {
    installViewServices(null);
    clearAppRuntime();
  });

  describe("pickAndSetVault", () => {
    it("opens the dialog, switches via set_vault, and invalidates the route", async () => {
      const invalidateRoute = vi.fn(async () => {});
      dialogMock.mockResolvedValueOnce({ ok: true, value: "/vault" });

      const ok = await pickAndSetVault(invalidateRoute);

      expect(ok).toBe(true);
      expect(hostCall.mock.calls).toContainEqual([
        "set_vault",
        { path: "/vault" },
      ]);
      expect(invalidateRoute.mock.calls).toHaveLength(1);
    });

    it("returns false without switching when the dialog is canceled", async () => {
      const invalidateRoute = vi.fn(async () => {});
      dialogMock.mockResolvedValueOnce({ ok: true, value: null });

      const ok = await pickAndSetVault(invalidateRoute);

      expect(ok).toBe(false);
      expect(hostCall.mock.calls).toHaveLength(0);
      expect(invalidateRoute.mock.calls).toHaveLength(0);
    });

    it("returns false when set_vault fails and leaves invalidation untouched", async () => {
      const invalidateRoute = vi.fn(async () => {});
      dialogMock.mockResolvedValueOnce({ ok: true, value: "/vault" });
      vi.mocked(hostCall).mockRejectedValueOnce(new Error("switch exploded"));

      const ok = await pickAndSetVault(invalidateRoute);

      expect(ok).toBe(false);
      expect(invalidateRoute.mock.calls).toHaveLength(0);
    });

    it("surfaces a failed dialog as TransportCallError", async () => {
      const invalidateRoute = vi.fn(async () => {});
      dialogMock.mockResolvedValueOnce({
        ok: false,
        error: {
          code: "internal",
          endpoint: "open_vault_dialog",
          message: "dialog exploded",
        },
      });

      await expect(pickAndSetVault(invalidateRoute)).rejects.toMatchObject({
        name: "TransportCallError",
        failure: { endpoint: "open_vault_dialog" },
      });
      expect(invalidateRoute.mock.calls).toHaveLength(0);
    });
  });

  describe("switchVaultTo", () => {
    it("uses the explicit invalidator when supplied", async () => {
      const invalidateRoute = vi.fn(async () => {});

      const ok = await switchVaultTo("/vault", invalidateRoute);

      expect(ok).toBe(true);
      expect(invalidateRoute.mock.calls).toHaveLength(1);
    });
  });

  describe("reindexVault", () => {
    it("re-indexes and invalidates the route", async () => {
      const invalidateRoute = vi.fn(async () => {});
      vi.mocked(hostCall).mockResolvedValueOnce(undefined);

      await reindexVault(invalidateRoute);

      expect(hostCall.mock.calls).toContainEqual(["reindex_vault"]);
      expect(invalidateRoute.mock.calls).toHaveLength(1);
    });

    it("propagates a reindex failure without invalidating", async () => {
      const invalidateRoute = vi.fn(async () => {});
      vi.mocked(hostCall).mockRejectedValueOnce(new Error("nope"));

      await expect(reindexVault(invalidateRoute)).rejects.toThrow("nope");
      expect(invalidateRoute.mock.calls).toHaveLength(0);
    });
  });

  describe("createNewVault", () => {
    it("creates the vault and invalidates the route", async () => {
      const invalidateRoute = vi.fn(async () => {});
      vi.mocked(hostCall).mockResolvedValueOnce({
        vault_path: "/home/user/docs/My Vault",
        note_count: 1,
        status: "cold_boot",
      });

      await createNewVault("/home/user/docs", "My Vault", invalidateRoute);

      expect(hostCall.mock.calls).toContainEqual([
        "create_new_vault",
        { parent_path: "/home/user/docs", name: "My Vault" },
      ]);
      expect(invalidateRoute.mock.calls).toHaveLength(1);
    });

    it("propagates a create failure without invalidating", async () => {
      const invalidateRoute = vi.fn(async () => {});
      vi.mocked(hostCall).mockRejectedValueOnce(
        new Error("A folder with this name already exists"),
      );

      await expect(
        createNewVault("/home/user/docs", "Existing", invalidateRoute),
      ).rejects.toThrow("A folder with this name already exists");
      expect(invalidateRoute.mock.calls).toHaveLength(0);
    });
  });

  describe("getDefaultVaultParent", () => {
    it("returns the default path from the backend", async () => {
      vi.mocked(hostCall).mockResolvedValueOnce("/home/user/Documents");

      const path = await getDefaultVaultParent();

      expect(hostCall.mock.calls).toContainEqual(["get_default_vault_parent"]);
      expect(path).toBe("/home/user/Documents");
    });

    it("returns null when the backend call fails", async () => {
      vi.mocked(hostCall).mockRejectedValueOnce(new Error("nope"));

      const path = await getDefaultVaultParent();

      expect(path).toBe(null);
    });
  });

  describe("pickVaultParent", () => {
    it("opens the new-vault folder dialog with its title", async () => {
      dialogMock.mockResolvedValueOnce({
        ok: true,
        value: "/chosen/folder",
      });

      const path = await pickVaultParent();

      expect(dialogMock.mock.calls).toContainEqual([
        { title: "Choose location for new vault" },
      ]);
      expect(path).toBe("/chosen/folder");
    });

    it("surfaces a failed dialog instead of returning null", async () => {
      dialogMock.mockResolvedValueOnce({
        ok: false,
        error: {
          code: "internal",
          endpoint: "open_vault_dialog",
          message: "dialog exploded",
        },
      });

      await expect(pickVaultParent()).rejects.toMatchObject({
        name: "TransportCallError",
      });
    });
  });
});
