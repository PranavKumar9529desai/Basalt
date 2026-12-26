import { beforeEach, describe, expect, it } from "vitest";

import { createVaultExplorerStore, type ExplorerGhostNode, type VaultExplorerStore } from "./explorer";

let useVaultExplorerStore: VaultExplorerStore;

function dirtyStore(): void {
  const store = useVaultExplorerStore.getState();
  store.setSelection(new Set(["a.md", "b.md"]));
  store.setAnchorId("a.md");
  store.setFocusedId("b.md");
  store.setCutIds(new Set(["c.md"]));
  store.setGhostNode({ name: "ghost.md", path: "ghost.md" } as ExplorerGhostNode);
  store.setRenamingNode({ name: "old.md", path: "old.md" } as ExplorerGhostNode);
  store.requestDelete(["a.md"], "a.md");
  store.setIsDeleting(true);
}

function expectInitial(): void {
  const state = useVaultExplorerStore.getState();
  expect(state.selectedIds.size).toBe(0);
  expect(state.anchorId).toBeNull();
  expect(state.focusedId).toBeNull();
  expect(state.cutIds.size).toBe(0);
  expect(state.ghostNode).toBeNull();
  expect(state.renamingNode).toBeNull();
  expect(state.isDeleteConfirmOpen).toBe(false);
  expect(state.pendingDeletePaths).toEqual([]);
  expect(state.pendingDeleteName).toBe("");
  expect(state.isDeleting).toBe(false);
}

describe("useVaultExplorerStore reset", () => {
  beforeEach(() => {
    useVaultExplorerStore = createVaultExplorerStore();
  });

  it("reset clears every vault-scoped field", () => {
    dirtyStore();
    useVaultExplorerStore.getState().reset();
    expectInitial();
  });

  it("reset on a clean store stays clean", () => {
    useVaultExplorerStore.getState().reset();
    expectInitial();
  });

  it("resetExplorer still clears every field", () => {
    dirtyStore();
    useVaultExplorerStore.getState().resetExplorer();
    expectInitial();
  });
});
