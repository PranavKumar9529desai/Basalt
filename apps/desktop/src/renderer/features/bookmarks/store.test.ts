import { beforeEach, describe, expect, it } from "vitest";
import { createBookmarksCollapsedStore } from "./lib/collapsedStore";

describe("bookmarks collapsed store", () => {
  const store = createBookmarksCollapsedStore(() => ["g1", "g2"]);

  beforeEach(() => {
    store.getState().resetCollapsedGroups();
  });

  it("toggles individual group collapse state", () => {
    store.getState().toggleGroupCollapse("g1");
    expect(store.getState().collapsedGroups).toEqual({ g1: true });
    store.getState().toggleGroupCollapse("g1");
    expect(store.getState().collapsedGroups).toEqual({ g1: false });
  });

  it("collapses and expands all groups", () => {
    store.getState().collapseAllGroups(["g1", "g2"]);
    expect(store.getState().collapsedGroups).toEqual({
      g1: true,
      g2: true,
    });
    store.getState().expandAllGroups();
    expect(store.getState().collapsedGroups).toEqual({});
  });

  it("resets collapsedGroups on resetCollapsedGroups()", () => {
    store.getState().collapseAllGroups(["g1"]);
    store.getState().resetCollapsedGroups();
    expect(store.getState().collapsedGroups).toEqual({});
  });
});
