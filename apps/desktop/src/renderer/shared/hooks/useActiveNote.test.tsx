import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  getTestWorkspace,
  openTabForTest,
  resetEmptyTestWorkspace,
} from "../commands/testUtils";
import { paneIdOfLeaf } from "../actions/workspaceLeaves";
import {
  getActiveNote,
  useActiveNote,
  isActiveEditorLeaf,
} from "./useActiveNote";

describe("useActiveNote", () => {
  beforeEach(() => {
    resetEmptyTestWorkspace();
  });

  it("is null when the focused pane has no active tab", () => {
    const { result } = renderHook(() => useActiveNote());
    expect(result.current).toBeNull();
  });

  it("derives path and name from the active tab", () => {
    openTabForTest({ path: "docs/hello.md", viewType: "markdown" });

    const { result } = renderHook(() => useActiveNote());
    expect(result.current).toEqual({ path: "docs/hello.md", name: "hello" });
  });

  it("follows tab activation", () => {
    const first = openTabForTest({ path: "a.md", viewType: "markdown" });
    openTabForTest({ path: "b.md", viewType: "markdown" });
    const { result } = renderHook(() => useActiveNote());

    act(() => {
      const leaf = getTestWorkspace().getLeafById(first);
      if (leaf) getTestWorkspace().setActiveLeaf(leaf);
    });
    expect(result.current).toEqual({ path: "a.md", name: "a" });
  });

  it("treats a view tab as no active note", () => {
    openTabForTest({ path: "view://graph", viewType: "graph" });

    const { result } = renderHook(() => useActiveNote());
    expect(result.current).toBeNull();
    expect(getActiveNote()).toBeNull();
  });

  it("exposes the same value to imperative callers", () => {
    openTabForTest({ path: "docs/hello.md", viewType: "markdown" });
    expect(getActiveNote()).toEqual({ path: "docs/hello.md", name: "hello" });
  });

  it("reports whether a leaf is focused", () => {
    const active = getTestWorkspace().activeLeaf!;
    expect(isActiveEditorLeaf(active.id)).toBe(true);
    // The pane id is not a leaf key: dual-key matching is deleted.
    expect(isActiveEditorLeaf(paneIdOfLeaf(active))).toBe(false);
    expect(isActiveEditorLeaf()).toBe(false);
  });
});
