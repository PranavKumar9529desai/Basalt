/**
 * `usePublishVaultUi` lifecycle.
 *
 * Note on what is NOT tested here: the pre-paint timing. `@testing-library`'s
 * `render()` flushes passive effects inside `act()`, so a test cannot tell
 * `useEffect` from `useLayoutEffect` — an assertion on store contents after
 * `render()` passes either way. The layout effect is therefore justified by the
 * React contract (layout effects run before paint), not by a test. What is
 * tested is the observable lifecycle a refactor could actually break.
 */
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakeController = { selectNode: vi.fn() };

vi.mock("../../features/tabs", () => ({
  findLeaf: () => null,
  getTabByPath: () => null,
}));

import {
  clearVaultWorkspace,
  getVaultWorkspace,
} from "../../features/vault";
import { usePublishVaultUi } from "./workspaceShellHooks";

function Publisher({ controller }: { controller: object }) {
  usePublishVaultUi({
    controller,
    mutations: { ghostNode: null },
    selection: { selectedIds: new Set<string>() },
  } as never);
  return null;
}

describe("usePublishVaultUi", () => {
  beforeEach(() => {
    clearVaultWorkspace();
  });

  afterEach(() => {
    clearVaultWorkspace();
    vi.clearAllMocks();
  });

  it("clears the published instances when the shell unmounts", () => {
    const { unmount } = render(<Publisher controller={fakeController} />);
    expect(getVaultWorkspace()?.controller).toBe(fakeController);

    unmount();

    // A vault switch remounts the shell; a stale controller left behind would
    // point registry views at a disposed vault.
    expect(getVaultWorkspace()?.controller).toBeUndefined();
  });

  it("republishes when the controller instance changes", () => {
    const nextController = { selectNode: vi.fn() };
    const { rerender } = render(<Publisher controller={fakeController} />);
    expect(getVaultWorkspace()?.controller).toBe(fakeController);

    rerender(<Publisher controller={nextController} />);

    expect(getVaultWorkspace()?.controller).toBe(nextController);
  });
});
