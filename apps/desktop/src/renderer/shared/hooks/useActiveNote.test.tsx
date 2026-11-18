import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { createLeaf, useTabsStore } from "../../features/tabs";
import {
  getActiveNote,
  useActiveNote,
  isActiveEditorPane,
} from "./useActiveNote";

function resetTabs() {
  const leaf = createLeaf();
  useTabsStore.setState({
    tabs: {},
    root: leaf,
    activePaneId: leaf.id,
  });
}

describe("useActiveNote", () => {
  beforeEach(resetTabs);

  it("is null when the focused pane has no active tab", () => {
    const { result } = renderHook(() => useActiveNote());
    expect(result.current).toBeNull();
  });

  it("derives path and name from the active tab", () => {
    useTabsStore
      .getState()
      .openPinned({ path: "docs/hello.md", viewType: "markdown" });

    const { result } = renderHook(() => useActiveNote());
    expect(result.current).toEqual({ path: "docs/hello.md", name: "hello" });
  });

  it("follows tab activation", () => {
    const first = useTabsStore
      .getState()
      .openPinned({ path: "a.md", viewType: "markdown" });
    useTabsStore.getState().openPinned({ path: "b.md", viewType: "markdown" });
    const { result } = renderHook(() => useActiveNote());

    act(() => useTabsStore.getState().activateTab(first));
    expect(result.current).toEqual({ path: "a.md", name: "a" });
  });

  it("treats a view tab as no active note", () => {
    useTabsStore
      .getState()
      .openPinned({ path: "view://graph", viewType: "graph" });

    const { result } = renderHook(() => useActiveNote());
    expect(result.current).toBeNull();
    expect(getActiveNote()).toBeNull();
  });

  it("exposes the same value to imperative callers", () => {
    useTabsStore
      .getState()
      .openPinned({ path: "docs/hello.md", viewType: "markdown" });
    expect(getActiveNote()).toEqual({ path: "docs/hello.md", name: "hello" });
  });

  it("reports whether a pane is focused", () => {
    const paneId = useTabsStore.getState().activePaneId;
    expect(isActiveEditorPane(paneId)).toBe(true);
    expect(isActiveEditorPane("other-pane")).toBe(false);
    expect(isActiveEditorPane()).toBe(false);
  });
});
