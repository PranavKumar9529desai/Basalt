import { beforeEach, describe, expect, it } from "vitest";
import {
  createVaultModalStore,
  createVaultTreePresentation,
  type VaultModalStore,
  type VaultTreePresentation,
} from "./store/index";

let modal: VaultModalStore;
let tree: VaultTreePresentation;

beforeEach(() => {
  modal = createVaultModalStore();
  tree = createVaultTreePresentation();
});

describe("vault modal store", () => {
  it("manages recovery modal visibility", () => {
    modal.getState().openRecovery("/path/to/note.md");
    expect(modal.getState().isRecoveryOpen).toBe(true);
    expect(modal.getState().recoveryPath).toBe("/path/to/note.md");

    modal.getState().closeRecovery();
    expect(modal.getState().isRecoveryOpen).toBe(false);
    expect(modal.getState().recoveryPath).toBeNull();
  });
});

describe("vault tree store", () => {
  beforeEach(() => {
    tree.store.getState().resetTree();
  });

  it("keeps state identity when opening a folder whose ancestors are already open", () => {
    tree.store.getState().openFolder("dir/nested");
    const opened = tree.store.getState();
    expect([...opened.openFolders].sort()).toEqual(["dir", "dir/nested"]);

    tree.store.getState().openFolder("dir/nested");
    expect(tree.store.getState()).toBe(opened);
  });
});
