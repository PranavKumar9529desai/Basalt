import { beforeEach, describe, expect, it, vi } from "vitest";
import { hostCommands, invoke } from "@workspace/platform";
import {
  createVaultPaletteStep,
  listVaultsSortedByRecents,
  pickAndSetVault,
  switchVault,
} from "./vaultPaletteStep";
import { invalidateRouter } from "../services/routerInvalidator";

vi.mock("@workspace/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/platform")>()),
  invoke: vi.fn(),
  advanceGeneration: vi.fn(() => 1),
  hostCommands: { open_vault_dialog: vi.fn() },
}));

vi.mock("../services/routerInvalidator", () => ({
  invalidateRouter: vi.fn(),
}));

describe("vaultPaletteStep", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("listVaultsSortedByRecents", () => {
    it("sorts vaults descending by last_opened", async () => {
      vi.mocked(invoke).mockResolvedValueOnce([
        { id: "v1", name: "Older Vault", path: "/path/older", last_opened: 100 },
        { id: "v2", name: "Recent Vault", path: "/path/recent", last_opened: 500 },
      ]);

      const sorted = await listVaultsSortedByRecents();
      expect(sorted.map((v) => v.id)).toEqual(["v2", "v1"]);
    });
  });

  describe("switchVault", () => {
    it("invokes set_vault and invalidates router", async () => {
      vi.mocked(invoke).mockResolvedValueOnce({} as unknown);
      const ok = await switchVault("/path/to/vault");
      expect(ok).toBe(true);
      expect(invoke).toHaveBeenCalledWith("set_vault", { path: "/path/to/vault" });
      expect(invalidateRouter).toHaveBeenCalledTimes(1);
    });
  });

  describe("pickAndSetVault", () => {
    it("opens dialog and sets chosen vault", async () => {
      vi.mocked(hostCommands.open_vault_dialog).mockResolvedValueOnce({
        ok: true,
        value: "/chosen/vault",
      });
      vi.mocked(invoke).mockResolvedValueOnce({} as unknown);

      const ok = await pickAndSetVault();
      expect(ok).toBe(true);
      expect(hostCommands.open_vault_dialog).toHaveBeenCalledWith();
      expect(invoke).toHaveBeenCalledWith("set_vault", { path: "/chosen/vault" });
      expect(invalidateRouter).toHaveBeenCalledTimes(1);
    });

    it("returns false if user cancels dialog", async () => {
      vi.mocked(hostCommands.open_vault_dialog).mockResolvedValueOnce({
        ok: true,
        value: null,
      });
      const ok = await pickAndSetVault();
      expect(ok).toBe(false);
      expect(invalidateRouter).not.toHaveBeenCalled();
    });

    it("surfaces a failed dialog instead of returning false", async () => {
      vi.mocked(hostCommands.open_vault_dialog).mockResolvedValueOnce({
        ok: false,
        error: {
          code: "request_failed",
          endpoint: "open_vault_dialog",
          message: "dialog exploded",
        },
      });

      await expect(pickAndSetVault()).rejects.toMatchObject({
        name: "SendError",
        failure: { endpoint: "open_vault_dialog" },
      });
      expect(invalidateRouter).not.toHaveBeenCalled();
    });
  });

  describe("createVaultPaletteStep", () => {
    it("returns expected step with recent vaults and browse option", async () => {
      vi.mocked(invoke).mockResolvedValueOnce([
        { id: "v1", name: "Personal", path: "/vaults/personal", last_opened: 1000 },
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
