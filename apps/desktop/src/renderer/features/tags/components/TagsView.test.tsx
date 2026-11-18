import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { invoke } from "@workspace/platform";
import { ViewServicesProvider, type ViewServices } from "@workspace/views";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TagEntry } from "../types";
import { TagsView } from "./TagsView";

vi.mock("@workspace/platform", () => ({ invoke: vi.fn() }));
vi.mock("@workspace/views", () => ({
  useViewServices: () => ({ openNote: vi.fn() }),
}));

const { loadMock, setColorMock, togglePinnedMock, tagsState } = vi.hoisted(() => ({
  loadMock: vi.fn().mockResolvedValue(undefined),
  setColorMock: vi.fn().mockResolvedValue(undefined),
  togglePinnedMock: vi.fn().mockResolvedValue(undefined),
  tagsState: {
    counts: null as Array<{
      tag: string;
      count: number;
      recursive: number;
    }> | null,
    loading: false,
    stale: false,
    error: null,
    records: {},
  },
  setColor: vi.fn().mockResolvedValue(undefined),
  togglePinned: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../vaultTagsStore", () => ({
  useVaultTagsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      ...tagsState,
      load: loadMock,
      loadRecords: vi.fn().mockResolvedValue(undefined),
      setColor: setColorMock,
      togglePinned: togglePinnedMock,
    }),
}));

vi.mock("../../vault", () => ({
  useIndexingStore: (selector: (state: { isIndexing: boolean }) => unknown) =>
    selector({ isIndexing: false }),
}));

// @tanstack/react-virtual measures the scroll element via offsetHeight /
// offsetWidth, which are 0 in jsdom. Force a non-zero viewport so the rows
// are actually rendered and assertable.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 300,
  });
});

const services = (openNote: ViewServices["openNote"]): ViewServices => ({
  openNote,
  markTabDirty: () => {},
  findLinkTarget: () => undefined,
  revealFolder: () => {},
  getOpenTabIds: () => new Set(),
  getOpenTabPaths: () => new Set(),
  getTabInfo: () => null,
  onTabStructureChanged: () => () => {},
  persistGraphState: () => {},
  getGraphState: () => undefined,
  vaultPath: null,
  renameNote: async () => ({ ok: true, path: "n.md" }),
});

const tag = (tag: string, count: number, recursive = count): TagEntry => ({
  tag,
  count,
  recursive,
});

describe("TagsView", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValue([]);
    loadMock.mockClear();
    tagsState.counts = null;
    tagsState.loading = false;
    tagsState.stale = false;
  });

  it("loads tag counts from the tags store", async () => {
    tagsState.counts = [tag("ideas", 3), tag("project/2026", 2)];

    render(<TagsView />);

    expect(await screen.findByText("ideas")).toBeInTheDocument();
    expect(screen.getByText("project")).toBeInTheDocument();
    expect(screen.getByText("2026")).toBeInTheDocument();
    expect(loadMock).toHaveBeenCalled();
  });

  it("shows the empty state when the vault has no tags", async () => {
    render(<TagsView />);

    expect(await screen.findByText(/No tags yet/i)).toBeInTheDocument();
  });

  it("browses a tag's notes in the pane when its row is clicked", async () => {
    tagsState.counts = [tag("ideas", 1)];
    vi.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_notes") return ["notes/a.md"];
      return [];
    }) as typeof invoke);

    render(<TagsView />);

    fireEvent.click(await screen.findByText("ideas"));
    expect(await screen.findByText("a")).toBeInTheDocument();
  });

  it("renders each tag's note count", async () => {
    tagsState.counts = [tag("ideas", 7)];
    render(<TagsView />);

    expect(await waitFor(() => screen.getByText("7"))).toBeInTheDocument();
  });
  it("supports tag sorting, nesting, expand-all, and filtering", async () => {
    tagsState.counts = [
      tag("dsa/array", 3),
      tag("dsa/stack", 1),
      tag("alpha", 2),
    ];
    render(<TagsView />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Change sort order" }));
    fireEvent.click(await screen.findByText("Name (A to Z)"));
    let treeItems = screen.getAllByRole("treeitem");
    expect(treeItems[0]).toHaveTextContent("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(screen.queryByText("array")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
    expect(screen.getByText("array")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide nested tags" }));
    expect(screen.getByText("dsa/array")).toBeInTheDocument();
    expect(screen.queryByText("array", { selector: "span.truncate" })).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: "Filter tags" }), {
      target: { value: "array" },
    });
    expect(screen.getByText("dsa/array")).toBeInTheDocument();
    expect(screen.queryByText("alpha")).not.toBeInTheDocument();
  });

  it("nests slash-tags under collapsible parents with aggregated counts", async () => {
    tagsState.counts = [tag("dsa/array", 8), tag("dsa/stack", 10)];
    render(<TagsView />);

    // Parent shows the segment with the summed count 8 + 10 = 18.
    expect(await screen.findByText("dsa")).toBeInTheDocument();
    expect(screen.getByText("18")).toBeInTheDocument();
    // Children read as tags (#leaf).
    expect(screen.getByText("array")).toBeInTheDocument();
    expect(screen.getByText("stack")).toBeInTheDocument();

    // Collapsing the parent hides the children.
    fireEvent.click(screen.getByLabelText("Collapse dsa"));
    expect(screen.queryByText("array")).not.toBeInTheDocument();
    expect(screen.queryByText("stack")).not.toBeInTheDocument();
  });

  it("browses a nested leaf under its full tag path when clicked", async () => {
    tagsState.counts = [tag("dsa/array", 8)];
    vi.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_notes") return ["notes/array.md"];
      return [];
    }) as typeof invoke);
    render(<TagsView />);

    fireEvent.click(await screen.findByText("array", { selector: "span.truncate" }));
    const path = await screen.findByRole("navigation", { name: "Tag path" });
    expect(path).toHaveTextContent("dsa/array");
    expect(await screen.findByRole("treeitem", { name: "array" })).toBeInTheDocument();
  });

  it("surfaces mutation errors in the pane", async () => {
    tagsState.counts = [tag("ideas", 3)];
    vi.mocked(invoke).mockRejectedValue(new Error("boom"));
    render(<TagsView />);

    fireEvent.contextMenu(await screen.findByText("ideas"));
    fireEvent.click(await screen.findByText("Rename Tag"));
    const input = screen.getByLabelText("Rename tag");
    fireEvent.change(input, { target: { value: "thoughts" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText("Error: boom")).toBeInTheDocument();
  });

  it("previews the affected notes before renaming", async () => {
    tagsState.counts = [tag("ideas", 3)];
    vi.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === "plan_tag_rename") {
        return { oldTag: "ideas", newTag: "thoughts", notes: 3, subtags: 1 };
      }
      if (channel === "tag_rename") return { count: 3 };
      return [];
    }) as typeof invoke);
    render(<TagsView />);

    fireEvent.contextMenu(await screen.findByText("ideas"));
    fireEvent.click(await screen.findByText("Rename Tag"));

    const input = screen.getByLabelText("Rename tag");
    expect(input).toHaveValue("ideas");

    fireEvent.change(input, { target: { value: "thoughts" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText("Rename tag")).toBeInTheDocument();
    expect(screen.getByText(/3 notes will be rewritten/i)).toBeInTheDocument();
    expect(screen.getByText(/including 1 subtag/i)).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith("plan_tag_rename", {
      oldTag: "ideas",
      newTag: "thoughts",
    });

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(invoke).toHaveBeenCalledWith("tag_rename", {
      oldTag: "ideas",
      newTag: "thoughts",
    });
  });

  it("undo stays disabled until an operation and never surfaces a raw error", async () => {
    tagsState.counts = [tag("ideas", 3)];
    vi.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === "plan_tag_rename") {
        return { oldTag: "ideas", newTag: "thoughts", notes: 3, subtags: 0 };
      }
      if (channel === "tag_rename") return { count: 3 };
      if (channel === "undo_tag_rename") return { count: 3 };
      return [];
    }) as typeof invoke);
    render(<TagsView />);

    await screen.findByText("ideas");
    const undo = screen.getByRole("button", { name: "Undo last tag operation" });
    expect(undo).toBeDisabled();
    fireEvent.click(undo);
    expect(invoke).not.toHaveBeenCalledWith("undo_tag_rename");
    expect(screen.queryByText(/nothing to undo/)).not.toBeInTheDocument();

    fireEvent.contextMenu(screen.getByText("ideas"));
    fireEvent.click(await screen.findByText("Rename Tag"));
    const input = screen.getByLabelText("Rename tag");
    fireEvent.change(input, { target: { value: "thoughts" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(await screen.findByRole("button", { name: "Rename" }));

    await waitFor(() => expect(undo).toBeEnabled());
    fireEvent.click(undo);
    expect(invoke).toHaveBeenCalledWith("undo_tag_rename");
  });

  it("lists untagged notes from the pane footer", async () => {
    tagsState.counts = [tag("ideas", 3)];
    vi.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === "get_untagged_notes") return ["loose.md"];
      if (channel === "get_tag_hygiene") return { tags: 1, singletons: 1 };
      return [];
    }) as typeof invoke);
    render(<TagsView />);

    fireEvent.click(await screen.findByRole("button", { name: /^Untagged/ }));
    expect(await screen.findByText("loose")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Back to tags"));
    expect(await screen.findByText("ideas")).toBeInTheDocument();
  });

  it("prompts merge confirmation when renaming onto an existing tag (clash rule)", async () => {
    tagsState.counts = [tag("ideas", 3), tag("thoughts", 5)];
    render(<TagsView />);

    fireEvent.contextMenu(await screen.findByText("ideas"));
    fireEvent.click(await screen.findByText("Rename Tag"));

    const input = screen.getByLabelText("Rename tag");
    fireEvent.change(input, { target: { value: "thoughts" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText("Merge tags")).toBeInTheDocument();
    expect(
      screen.getByText(/Tag #thoughts already exists/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Merge" }));

    expect(invoke).toHaveBeenCalledWith("tag_rename", {
      oldTag: "ideas",
      newTag: "thoughts",
    });
  });

  it("prompts delete confirmation and deletes tag when confirmed", async () => {
    tagsState.counts = [tag("ideas", 3)];
    render(<TagsView />);

    fireEvent.contextMenu(await screen.findByText("ideas"));
    fireEvent.click(await screen.findByText("Delete Tag"));

    expect(await screen.findByText("Delete #ideas?")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(invoke).toHaveBeenCalledWith("tag_delete", { tag: "ideas" });
  });

  it("keeps a group row as a fold and browses it only from its action", async () => {
    vi.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_counts") return [tag("dsa/array", 3)];
      if (channel === "get_tag_notes") return ["notes/a.md"];
      return [];
    }) as typeof invoke);
    render(<TagsView />);

    const group = (await screen.findByText("dsa")).closest('[role="treeitem"]');
    expect(group).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(group!);
    expect(group).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("array")).not.toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalledWith("get_tag_notes", expect.anything());

    fireEvent.click(group!);
    fireEvent.click(
      screen.getByRole("button", { name: "Browse notes tagged dsa" }),
    );
    expect(await screen.findByText("a")).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith("get_tag_notes", {
      tag: "dsa",
      includeDescendants: true,
    });
  });

  it("lifts pinned tags into their own shelf with a full path", async () => {
    useTagRecordsStore.setState({
      records: { "dsa/array": { key: "dsa/array", pinned: true } },
    });
    vi.mocked(invoke).mockResolvedValue([tag("dsa/array", 3), tag("dsa/stack", 1)]);
    render(<TagsView />);

    expect(await screen.findByText("Pinned")).toBeInTheDocument();
    expect(screen.getByText("dsa/array")).toBeInTheDocument();
    expect(
      screen.queryByText("array", { selector: "span.truncate" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("stack")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Unpin tag dsa/array" }),
    ).toBeInTheDocument();
  });

  it("folds and expands the pinned shelf", async () => {
    useTagRecordsStore.setState({
      records: { "dsa/array": { key: "dsa/array", pinned: true } },
    });
    vi.mocked(invoke).mockResolvedValue([tag("dsa/array", 3), tag("dsa/stack", 1)]);
    render(<TagsView />);

    expect(await screen.findByText("dsa/array")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Collapse pinned tags" }),
    );
    expect(screen.queryByText("dsa/array")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand pinned tags" }));
    expect(screen.getByText("dsa/array")).toBeInTheDocument();
  });

  it("narrows the tree to single-use tags from the footer chip", async () => {
    vi.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_counts") return [tag("solo", 1), tag("multi", 4)];
      if (channel === "get_tag_hygiene") return { tags: 2, singletons: 1 };
      return [];
    }) as typeof invoke);
    render(<TagsView />);

    expect(await screen.findByText("multi")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Used once/ }));
    expect(screen.getByText("solo")).toBeInTheDocument();
    expect(screen.queryByText("multi")).not.toBeInTheDocument();
  });

  it("shows the folder when two notes share a file name", async () => {
    vi.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_counts") return [tag("ideas", 2)];
      if (channel === "get_tag_notes") return ["notes/a/Note.md", "notes/b/Note.md"];
      return [];
    }) as typeof invoke);
    render(<TagsView />);

    fireEvent.click(await screen.findByText("ideas"));
    await screen.findByText("notes/a");
    expect(screen.getAllByText("Note")).toHaveLength(2);
    expect(screen.getByText("notes/b")).toBeInTheDocument();
  });

  it("opens the clicked note through the view services", async () => {
    const openNote = vi.fn().mockResolvedValue("tab-1");
    vi.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_counts") return [tag("ideas", 1)];
      if (channel === "get_tag_notes") return ["notes/a.md"];
      return [];
    }) as typeof invoke);
    render(
      <ViewServicesProvider services={services(openNote)}>
        <TagsView />
      </ViewServicesProvider>,
    );

    fireEvent.click(await screen.findByText("ideas"));
    fireEvent.click(await screen.findByText("a"));
    expect(openNote).toHaveBeenCalledWith("notes/a.md");
  });
});
