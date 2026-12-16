import { beforeEach, describe, expect, it } from "vitest";
import { useVaultModalStore, useVaultTreeStore } from "./store";

describe("useVaultModalStore", () => {
  it("manages recovery modal visibility", () => {
    useVaultModalStore.getState().openRecovery("/path/to/note.md");
    expect(useVaultModalStore.getState().isRecoveryOpen).toBe(true);
    expect(useVaultModalStore.getState().recoveryPath).toBe("/path/to/note.md");

    useVaultModalStore.getState().closeRecovery();
    expect(useVaultModalStore.getState().isRecoveryOpen).toBe(false);
    expect(useVaultModalStore.getState().recoveryPath).toBeNull();
  });
});

describe("useVaultTreeStore", () => {
  beforeEach(() => {
    useVaultTreeStore.getState().resetTree();
  });

  it("keeps state identity when opening a folder whose ancestors are already open", () => {
    useVaultTreeStore.getState().openFolder("dir/nested");
    const opened = useVaultTreeStore.getState();
    expect([...opened.openFolders].sort()).toEqual(["dir", "dir/nested"]);

    useVaultTreeStore.getState().openFolder("dir/nested");
    expect(useVaultTreeStore.getState()).toBe(opened);
  });
});
