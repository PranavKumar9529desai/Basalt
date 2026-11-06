import { beforeEach, describe, expect, it, vi } from "vitest";
import { useVaultUiStore } from "./vaultUiStore";

/**
 * The shell publishes on every render because its producer hooks return fresh
 * literals. Publishing must therefore be idempotent one level deep: a new
 * literal over the same members must not wake the dock views, or their effects
 * (file-tree auto-reveal) re-enter the shell through `selectNode` and the app
 * dies with "Maximum update depth exceeded".
 */
function members() {
  return {
    controller: {
      selectNode: () => {},
      createNoteInstant: () => {},
    } as never,
    mutations: { createNote: () => {} } as never,
    selection: {
      selectedIds: new Set<string>(),
      selectOne: () => {},
    } as never,
  };
}

describe("useVaultUiStore.publish", () => {
  beforeEach(() => {
    useVaultUiStore.getState().clear();
  });

  it("keeps the published state when the members are unchanged", () => {
    const shared = members();
    useVaultUiStore.getState().publish({ vaultPath: "/vault", ...shared });
    const published = useVaultUiStore.getState();
    const listener = vi.fn();
    const unsubscribe = useVaultUiStore.subscribe(listener);

    // What the shell does on its next render: same members, new containers.
    useVaultUiStore.getState().publish({ vaultPath: "/vault", ...shared });

    expect(listener).not.toHaveBeenCalled();
    expect(useVaultUiStore.getState().controller).toBe(published.controller);
    unsubscribe();
  });

  it("publishes when a member changes", () => {
    useVaultUiStore.getState().publish({ vaultPath: "/vault", ...members() });
    const listener = vi.fn();
    const unsubscribe = useVaultUiStore.subscribe(listener);

    const next = members();
    useVaultUiStore.getState().publish({ vaultPath: "/vault", ...next });

    expect(listener).toHaveBeenCalled();
    expect(useVaultUiStore.getState().controller).toBe(next.controller);
    unsubscribe();
  });

  it("publishes on vault switch even when the members match", () => {
    const shared = members();
    useVaultUiStore.getState().publish({ vaultPath: "/vault-a", ...shared });
    useVaultUiStore.getState().publish({ vaultPath: "/vault-b", ...shared });

    expect(useVaultUiStore.getState().vaultPath).toBe("/vault-b");
  });
});
