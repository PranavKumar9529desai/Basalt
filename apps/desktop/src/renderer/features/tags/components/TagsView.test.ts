import {
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/dom";
function act<T>(fn: () => T): T {
  return fn();
}

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TagEntry } from "../types";
import { mountTagsView, type TagsViewHandle } from "./TagsView.native";
import { mountTagColorStyles } from "./TagColorStyles.native";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            if (endpoint === "get_tag_counts") {
              return (...args: unknown[]) =>
                getTagCountsMock(...args).then((value: unknown) => ({
                  ok: true,
                  value,
                }));
            }
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    // `useTagCounts` pulls through the platform singleton now.
    getDirectTransport: () => ({
      send: async (command: string, args?: Record<string, unknown>) => {
        if (command === "get_tag_counts") {
          return {
            ok: true,
            value: await getTagCountsMock(args),
          };
        }
        throw new Error(`unexpected direct command in test: ${command}`);
      },
      sendBinary: async () => ({ ok: true, value: new Uint8Array() }),
      sendBytes: async () => ({ ok: true, value: undefined }),
      attachPort: () => {},
      shutdown: () => {},
      pendingCount: 0,
      droppedFrames: 0,
    }),
    queries: mockQueries(),
  };
});
const { getTagCountsMock, openNoteMock, tagsState, tagEventHandlers } =
  vi.hoisted(() => ({
    getTagCountsMock: vi.fn(),
    openNoteMock: vi.fn().mockResolvedValue("tab-1"),
    tagsState: {
      counts: null as Array<{
        tag: string;
        count: number;
        recursive: number;
      }> | null,
      records: {} as Record<string, unknown>,
    },
    tagEventHandlers: new Map<string, Set<(payload: never) => void>>(),
  }));

function emitTagEvent(topic: string, payload: unknown) {
  for (const handler of tagEventHandlers.get(topic) ?? []) {
    handler(payload as never);
  }
}

import { TagRecordsController } from "../lib/tagRecordsController";
import type { TagCountsAppLike } from "../types";
import type { ViewServices } from "@workspace/app-api";

const fakeTagRecords = new TagRecordsController(() => ({
  setTagRecord: async (args) => {
    const existing = tagsState.records[args.key] ?? {};
    const next = { ...(existing as Record<string, unknown>), ...args };
    tagsState.records[args.key] = next;
    return next;
  },
}));

/** Structural App hub fake: counts ride the direct transport; records/hygiene ride the endpoint tables. */
const fakeApp: TagCountsAppLike = {
  directTransport: {
    send: async (command: string, args?: Record<string, unknown>) => {
      if (command === "get_tag_counts") {
        return { ok: true, value: await getTagCountsMock(args) };
      }
      return { ok: true, value: await hostCall(command, args) };
    },
    sendBinary: async () => ({ ok: true, value: new Uint8Array() }),
    sendBytes: async () => ({ ok: true, value: undefined }),
    attachPort: () => {},
    shutdown: () => {},
    advanceGeneration: () => 0,
    adoptGeneration: () => {},
    snapshotGeneration: () => 0,
    pendingCount: 0,
    droppedFrames: 0,
  } as unknown as TagCountsAppLike["directTransport"],
  endpoints: {
    queries: new Proxy(
      {},
      {
        get(_target, endpoint: string) {
          if (endpoint === "get_tag_records") {
            return async () => ({
              ok: true,
              value: Object.values(tagsState.records),
            });
          }
          if (endpoint === "get_tag_hygiene") {
            return async () => ({
              ok: true,
              value: await (async () => {
                const value = (await hostCall("get_tag_hygiene")) as {
                  tags?: number;
                  singletons?: number;
                } | null;
                return value && typeof value.tags === "number"
                  ? value
                  : { tags: tagsState.counts?.length ?? 0, singletons: 0 };
              })(),
            });
          }
          return (...args: unknown[]) =>
            hostCall(endpoint, ...args).then((value: unknown) => ({
              ok: true,
              value,
            }));
        },
      },
    ),
    hostCommands: {},
    bulk: {},
  } as unknown as TagCountsAppLike["endpoints"],
  tagRecords: fakeTagRecords,
  events: {
    on: (topic: string, listener: (payload: never) => void) => {
      let set = tagEventHandlers.get(topic);
      if (!set) {
        set = new Set();
        tagEventHandlers.set(topic, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
  },
} as unknown as TagCountsAppLike;

const tagServices = {
  endpoints: fakeApp.endpoints,
  openNote: openNoteMock,
} as unknown as ViewServices;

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

const tag = (tag: string, count: number, recursive = count): TagEntry => ({
  tag,
  count,
  recursive,
});

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function renderTags(props: { app?: TagCountsAppLike | null } = {}): TagsViewHandle {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const handle = mountTagsView(container, {
    app: fakeApp,
    services: tagServices,
    ...props,
  });
  cleanups.push(() => {
    handle.destroy();
    container.remove();
  });
  return handle;
}

describe("TagsView", () => {
  beforeEach(() => {
    vi.mocked(hostCall).mockReset();
    vi.mocked(hostCall).mockResolvedValue([]);
    tagsState.counts = null;
    tagsState.records = {};
    fakeTagRecords.reset();
    getTagCountsMock.mockReset();
    getTagCountsMock.mockImplementation(async () => tagsState.counts ?? []);
  });

  it("loads tag counts from the App hub pull", async () => {
    tagsState.counts = [tag("ideas", 3), tag("project/2026", 2)];

    renderTags();

    expect(await screen.findByText("ideas")).toBeInTheDocument();
    expect(screen.getByText("project")).toBeInTheDocument();
    expect(screen.getByText("2026")).toBeInTheDocument();
    expect(getTagCountsMock).toHaveBeenCalled();
  });

  it("shows the empty state when the vault has no tags", async () => {
    renderTags();

    expect(await screen.findByText(/No tags yet/i)).toBeInTheDocument();
  });

  it("browses a tag's notes in the pane when its row is clicked", async () => {
    tagsState.counts = [tag("ideas", 1)];
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_notes") return ["notes/a.md"];
      return [];
    }) as typeof hostCall);

    renderTags();

    fireEvent.click(await screen.findByText("ideas"));
    expect(await screen.findByText("a")).toBeInTheDocument();
  });

  it("renders each tag's note count", async () => {
    tagsState.counts = [tag("ideas", 7)];
    renderTags();

    expect(await waitFor(() => screen.getByText("7"))).toBeInTheDocument();
  });
  it("supports tag sorting, nesting, expand-all, and filtering", async () => {
    tagsState.counts = [
      tag("dsa/array", 3),
      tag("dsa/stack", 1),
      tag("alpha", 2),
    ];
    renderTags();
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Change sort order" }));
    fireEvent.click(await screen.findByText("Name (A to Z)"));
    let treeItems = screen.getAllByRole("treeitem");
    expect(treeItems[0]).toHaveTextContent("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(screen.queryByText("array")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
    expect(screen.getByText("array")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Toggle nested tags" }));
    expect(screen.getByText("dsa/array")).toBeInTheDocument();
    expect(
      screen.queryByText("array", { selector: "span.truncate" }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole("textbox", { name: "Filter tags" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Toggle tag filter" }));
    const filterInput = screen.getByRole("textbox", { name: "Filter tags" });
    expect(filterInput).toHaveFocus();
    fireEvent.change(filterInput, {
      target: { value: "array" },
    });
    expect(screen.getByText("dsa/array")).toBeInTheDocument();
    expect(screen.queryByText("alpha")).not.toBeInTheDocument();

    fireEvent.keyDown(filterInput, { key: "Escape" });
    expect(
      screen.queryByRole("textbox", { name: "Filter tags" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("alpha")).toBeInTheDocument();
  });

  it("nests slash-tags under collapsible parents with aggregated counts", async () => {
    tagsState.counts = [tag("dsa/array", 8), tag("dsa/stack", 10)];
    renderTags();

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
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_notes") return ["notes/array.md"];
      return [];
    }) as typeof hostCall);
    renderTags();

    fireEvent.click(
      await screen.findByText("array", { selector: "span.truncate" }),
    );
    const path = await screen.findByRole("navigation", { name: "Tag path" });
    expect(path).toHaveTextContent("dsa/array");
    expect(
      await screen.findByRole("treeitem", { name: "array" }),
    ).toBeInTheDocument();
  });

  it("surfaces mutation errors in the pane", async () => {
    tagsState.counts = [tag("ideas", 3)];
    vi.mocked(hostCall).mockRejectedValue(new Error("boom"));
    renderTags();

    fireEvent.contextMenu(await screen.findByText("ideas"));
    fireEvent.click(await screen.findByText("Rename Tag"));
    const input = screen.getByLabelText("Rename tag");
    fireEvent.change(input, { target: { value: "thoughts" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText("Error: boom")).toBeInTheDocument();
  });

  it("previews the affected notes before renaming", async () => {
    tagsState.counts = [tag("ideas", 3)];
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "plan_tag_rename") {
        return { old_tag: "ideas", new_tag: "thoughts", notes: 3, subtags: 1 };
      }
      if (channel === "tag_rename") return { count: 3 };
      return [];
    }) as typeof hostCall);
    renderTags();

    fireEvent.contextMenu(await screen.findByText("ideas"));
    fireEvent.click(await screen.findByText("Rename Tag"));

    const input = screen.getByLabelText("Rename tag");
    expect(input).toHaveValue("ideas");

    fireEvent.change(input, { target: { value: "thoughts" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText("Rename tag")).toBeInTheDocument();
    expect(screen.getByText(/3 notes will be rewritten/i)).toBeInTheDocument();
    expect(screen.getByText(/including 1 subtag/i)).toBeInTheDocument();
    expect(hostCall).toHaveBeenCalledWith("plan_tag_rename", {
      old_tag: "ideas",
      new_tag: "thoughts",
    });

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(hostCall).toHaveBeenCalledWith("tag_rename", {
      old_tag: "ideas",
      new_tag: "thoughts",
    });
  });

  it("undo stays disabled until an operation and never surfaces a raw error", async () => {
    tagsState.counts = [tag("ideas", 3)];
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "plan_tag_rename") {
        return { old_tag: "ideas", new_tag: "thoughts", notes: 3, subtags: 0 };
      }
      if (channel === "tag_rename") return { count: 3 };
      if (channel === "undo_tag_rename") return { count: 3 };
      return [];
    }) as typeof hostCall);
    renderTags();

    await screen.findByText("ideas");
    const undo = screen.getByRole("button", {
      name: "Undo last tag operation",
    });
    expect(undo).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(undo);
    expect(hostCall).not.toHaveBeenCalledWith("undo_tag_rename");
    expect(screen.queryByText(/nothing to undo/)).not.toBeInTheDocument();

    fireEvent.contextMenu(screen.getByText("ideas"));
    fireEvent.click(await screen.findByText("Rename Tag"));
    const input = screen.getByLabelText("Rename tag");
    fireEvent.change(input, { target: { value: "thoughts" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.click(await screen.findByRole("button", { name: "Rename" }));

    await waitFor(() => expect(undo).not.toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(undo);
    expect(hostCall).toHaveBeenCalledWith("undo_tag_rename");
  });

  it("lists untagged notes from the pane footer", async () => {
    tagsState.counts = [tag("ideas", 3)];
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "get_untagged_notes") return ["loose.md"];
      if (channel === "get_tag_hygiene")
        return { tags: 1, singletons: 1, untagged: 1 };
      return [];
    }) as typeof hostCall);
    renderTags();

    // The footer count rides the hygiene pull: no untagged path transfer
    // happens until the Untagged scope is actually opened.
    expect(
      await screen.findByRole("button", { name: /^Untagged\s*1/ }),
    ).toBeInTheDocument();
    expect(hostCall).not.toHaveBeenCalledWith("get_untagged_notes");

    fireEvent.click(screen.getByRole("button", { name: /^Untagged/ }));
    expect(await screen.findByText("loose")).toBeInTheDocument();
    expect(hostCall).toHaveBeenCalledWith("get_untagged_notes");
    fireEvent.click(screen.getByLabelText("Back to tags"));
    expect(await screen.findByText("ideas")).toBeInTheDocument();
  });

  it("refreshes the untagged count on a structural batch without transferring paths", async () => {
    tagsState.counts = [tag("ideas", 3)];
    let untagged = 1;
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_hygiene")
        return { tags: 1, singletons: 0, untagged };
      return [];
    }) as typeof hostCall);
    renderTags();

    expect(
      await screen.findByRole("button", { name: /^Untagged\s*1/ }),
    ).toBeInTheDocument();

    // A new untagged note is structural-only (no tag/link refresh): the
    // counts pull it triggers re-reads hygiene, including the count.
    untagged = 3;
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_hygiene")
        return { tags: 1, singletons: 0, untagged };
      return [];
    }) as typeof hostCall);
    act(() => {
      emitTagEvent("vault:structure-changed", {
        generation: 1,
        truncated: false,
        needsLinkRefresh: false,
        needsTreeRefresh: true,
      });
    });

    expect(
      await screen.findByRole("button", { name: /^Untagged\s*3/ }),
    ).toBeInTheDocument();
    expect(hostCall).not.toHaveBeenCalledWith("get_untagged_notes");
  });

  it("prompts merge confirmation when renaming onto an existing tag (clash rule)", async () => {
    tagsState.counts = [tag("ideas", 3), tag("thoughts", 5)];
    renderTags();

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

    expect(hostCall).toHaveBeenCalledWith("tag_rename", {
      old_tag: "ideas",
      new_tag: "thoughts",
    });
  });

  it("prompts delete confirmation and deletes tag when confirmed", async () => {
    tagsState.counts = [tag("ideas", 3)];
    renderTags();

    fireEvent.contextMenu(await screen.findByText("ideas"));
    fireEvent.click(await screen.findByText("Delete Tag"));

    expect(await screen.findByText("Delete #ideas?")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(hostCall).toHaveBeenCalledWith("tag_delete", { tag: "ideas" });
  });

  it("keeps a group row as a fold and browses it only from its action", async () => {
    tagsState.counts = [tag("dsa/array", 3)];
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_notes") return ["notes/a.md"];
      return [];
    }) as typeof hostCall);
    renderTags();

    const group = (await screen.findByText("dsa")).closest('[role="treeitem"]');
    expect(group).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(group!);
    expect(group).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("array")).not.toBeInTheDocument();
    expect(hostCall).not.toHaveBeenCalledWith(
      "get_tag_notes",
      expect.anything(),
    );

    fireEvent.click(group!);
    fireEvent.click(
      screen.getByRole("button", { name: "Browse notes tagged dsa" }),
    );
    expect(await screen.findByText("a")).toBeInTheDocument();
    expect(hostCall).toHaveBeenCalledWith("get_tag_notes", {
      tag: "dsa",
      include_descendants: true,
    });
  });

  it("lifts pinned tags into their own shelf with a full path", async () => {
    tagsState.records = {
      "dsa/array": { key: "dsa/array", pinned: true },
    };
    tagsState.counts = [tag("dsa/array", 3), tag("dsa/stack", 1)];
    renderTags();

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

  it("renders tag rows without a hover tooltip", async () => {
    tagsState.counts = [tag("ideas", 3)];
    renderTags();

    const name = await screen.findByText("ideas");
    expect(name.closest('[data-slot="tooltip-trigger"]')).toBeNull();
    expect(name.closest("[title]")).toBeNull();
  });

  it("folds and expands the pinned shelf", async () => {
    tagsState.records = {
      "dsa/array": { key: "dsa/array", pinned: true },
    };
    tagsState.counts = [tag("dsa/array", 3), tag("dsa/stack", 1)];
    renderTags();

    expect(await screen.findByText("dsa/array")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Collapse pinned tags" }),
    );
    expect(screen.queryByText("dsa/array")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand pinned tags" }));
    expect(screen.getByText("dsa/array")).toBeInTheDocument();
  });

  it("narrows the tree to single-use tags from the footer chip", async () => {
    tagsState.counts = [tag("solo", 1), tag("multi", 4)];
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_hygiene") return { tags: 2, singletons: 1 };
      return [];
    }) as typeof hostCall);
    renderTags();

    expect(await screen.findByText("multi")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Used once/ }));
    expect(screen.getByText("solo")).toBeInTheDocument();
    expect(screen.queryByText("multi")).not.toBeInTheDocument();
  });

  it("shows the folder when two notes share a file name", async () => {
    tagsState.counts = [tag("ideas", 2)];
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_notes")
        return ["notes/a/Note.md", "notes/b/Note.md"];
      return [];
    }) as typeof hostCall);
    renderTags();

    fireEvent.click(await screen.findByText("ideas"));
    await screen.findByText("notes/a");
    expect(screen.getAllByText("Note")).toHaveLength(2);
    expect(screen.getByText("notes/b")).toBeInTheDocument();
  });

  it("does not let a stale pull clobber a newer epoch", async () => {
    const stalePull =
      Promise.withResolvers<
        Array<{ tag: string; count: number; recursive: number }>
      >();
    getTagCountsMock
      .mockImplementationOnce(() => stalePull.promise)
      .mockImplementation(async () => [
        { tag: "fresh", count: 2, recursive: 2 },
      ]);

    renderTags();
    expect(getTagCountsMock).toHaveBeenCalledTimes(1);

    // Hard reset bumps the epoch and (after the debounce) pulls fresh rows.
    act(() => {
      emitTagEvent("vault:reset", {
        ingressEpoch: 1,
        generation: null,
        reason: "test",
      });
    });
    expect(await screen.findByText("fresh")).toBeInTheDocument();

    // The older in-flight fetch settling late leaves the fresh result intact
    // rows or its loading state.
    await act(async () => {
      stalePull.resolve([{ tag: "stale", count: 1, recursive: 1 }]);
      await stalePull.promise;
    });
    expect(screen.getByText("fresh")).toBeInTheDocument();
    expect(screen.queryByText("stale")).not.toBeInTheDocument();
  });

  it("opens the clicked note through the view services", async () => {
    tagsState.counts = [tag("ideas", 1)];
    vi.mocked(hostCall).mockImplementation((async (channel: string) => {
      if (channel === "get_tag_notes") return ["notes/a.md"];
      return [];
    }) as typeof hostCall);
    renderTags();

    fireEvent.click(await screen.findByText("ideas"));
    fireEvent.click(await screen.findByText("a"));
    expect(openNoteMock).toHaveBeenCalledWith("notes/a.md");
  });
});

describe("TagColorStyles", () => {
  it("renders tag colors from app.tagRecords and reloads on vault:reset", async () => {
    let rows = [{ key: "ideas", color: "#ff0000" }];
    const resetListeners = new Set<(payload: unknown) => void>();
    const service = new TagRecordsController(() => ({
      setTagRecord: async (args) => ({ ...args }),
    }));
    const app: TagCountsAppLike = {
      tagRecords: service,
      endpoints: {
        queries: {
          get_tag_records: vi.fn(async () => ({ ok: true, value: rows })),
          set_tag_record: vi.fn(async (args) => ({ ok: true, value: args })),
        },
      } as unknown as TagCountsAppLike["endpoints"],
      events: {
        on: (topic: string, listener: (payload: unknown) => void) => {
          if (topic === "vault:reset") {
            resetListeners.add(listener);
            return () => resetListeners.delete(listener);
          }
          return () => {};
        },
      } as unknown as TagCountsAppLike["events"],
    };

    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountTagColorStyles(container, app);
    cleanups.push(() => {
      handle.destroy();
      container.remove();
    });
    await waitFor(() => {
      const css = container.querySelector("style")?.textContent ?? "";
      expect(css).toContain('[data-tag-key="ideas"]');
      expect(css).toContain("#ff0000");
    });

    rows = [{ key: "notes", color: "#00ff00" }];
    for (const listener of resetListeners) listener({});

    await waitFor(() => {
      const css = container.querySelector("style")?.textContent ?? "";
      expect(css).not.toContain('[data-tag-key="ideas"]');
      expect(css).toContain('[data-tag-key="notes"]');
      expect(css).toContain("#00ff00");
    });
  });
});
