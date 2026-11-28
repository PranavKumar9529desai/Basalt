import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@workspace/platform";
import {
  createVaultPaletteStep,
  listVaultsSortedByRecents,
  pickAndSetVault,
  switchVault,
} from "./vaultPaletteStep";
import { invalidateRouter } from "../services/routerInvalidator";

vi.mock("@workspace/platform", () => ({
  invoke: vi.fn(),
  advanceGeneration: vi.fn(() => 1),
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
      vi.mocked(invoke)
        .mockResolvedValueOnce("/chosen/vault")
        .mockResolvedValueOnce({} as unknown);

      const ok = await pickAndSetVault();
      expect(ok).toBe(true);
      expect(invoke).toHaveBeenCalledWith("open_vault_dialog");
      expect(invoke).toHaveBeenCalledWith("set_vault", { path: "/chosen/vault" });
      expect(invalidateRouter).toHaveBeenCalledTimes(1);
    });

    it("returns false if user cancels dialog", async () => {
      vi.mocked(invoke).mockResolvedValueOnce(null);
      const ok = await pickAndSetVault();
      expect(ok).toBe(false);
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
