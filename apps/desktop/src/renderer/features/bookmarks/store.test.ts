import { beforeEach, describe, expect, it } from "vitest";
import { useBookmarksStore } from "./store";

describe("useBookmarksStore presentation state", () => {
  beforeEach(() => {
    useBookmarksStore.getState().reset();
  });

  it("toggles individual group collapse state", () => {
    useBookmarksStore.getState().toggleGroupCollapse("g1");
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({ g1: true });
    useBookmarksStore.getState().toggleGroupCollapse("g1");
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({ g1: false });
  });

  it("collapses and expands all groups", () => {
    useBookmarksStore.getState().collapseAllGroups(["g1", "g2"]);
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({
      g1: true,
      g2: true,
    });
    useBookmarksStore.getState().expandAllGroups();
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({});
  });

  it("resets collapsedGroups on reset()", () => {
    useBookmarksStore.getState().collapseAllGroups(["g1"]);
    useBookmarksStore.getState().reset();
    expect(useBookmarksStore.getState().collapsedGroups).toEqual({});
  });
});
