import { beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceToggleStore } from "./useWorkspaceToggleStore";
import { triggerWorkspaceSave } from "./workspacePersistence";

vi.mock("./workspacePersistence", () => ({
  triggerWorkspaceSave: vi.fn(),
}));

describe("useWorkspaceToggleStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useWorkspaceToggleStore.setState({ sets: {} });
  });

  it("toggles items in a namespace and triggers workspace save", () => {
    const store = useWorkspaceToggleStore.getState();

    expect(store.has("pins", "a")).toBe(false);
    expect(store.get("pins")).toEqual([]);

    store.toggle("pins", "a");
    expect(useWorkspaceToggleStore.getState().has("pins", "a")).toBe(true);
    expect(useWorkspaceToggleStore.getState().get("pins")).toEqual(["a"]);
    expect(triggerWorkspaceSave).toHaveBeenCalledTimes(1);

    useWorkspaceToggleStore.getState().toggle("pins", "a");
    expect(useWorkspaceToggleStore.getState().has("pins", "a")).toBe(false);
    expect(useWorkspaceToggleStore.getState().get("pins")).toEqual([]);
    expect(triggerWorkspaceSave).toHaveBeenCalledTimes(2);
  });

  it("supports add, remove, and bulk set", () => {
    const store = useWorkspaceToggleStore.getState();

    store.add("favorites", "file1.md");
    store.add("favorites", "file1.md"); // duplicate ignored
    expect(useWorkspaceToggleStore.getState().get("favorites")).toEqual(["file1.md"]);

    store.add("favorites", "file2.md");
    expect(useWorkspaceToggleStore.getState().get("favorites")).toEqual(["file1.md", "file2.md"]);

    store.remove("favorites", "file1.md");
    expect(useWorkspaceToggleStore.getState().get("favorites")).toEqual(["file2.md"]);

    store.set("favorites", ["file3.md", "file4.md"]);
    expect(useWorkspaceToggleStore.getState().get("favorites")).toEqual(["file3.md", "file4.md"]);
  });

  it("hydrates from snapshot without triggering save", () => {
    useWorkspaceToggleStore.getState().initFromSnapshot({
      pinnedCommands: ["cmd.save", "cmd.open"],
      recentTags: ["#inbox"],
    });

    expect(useWorkspaceToggleStore.getState().get("pinnedCommands")).toEqual(["cmd.save", "cmd.open"]);
    expect(useWorkspaceToggleStore.getState().get("recentTags")).toEqual(["#inbox"]);
    expect(triggerWorkspaceSave).not.toHaveBeenCalled();
  });
});
