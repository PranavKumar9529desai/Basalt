import { beforeEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ViewRegistry } from "../app/ViewRegistry";
import { getAppRuntime } from "./appRuntimeRef";
import { reconcileRestoredTabs } from "../session/reconcileRestoredTabs";
import {
  getTestWorkspace,
  resetEmptyTestWorkspace,
  resetTestWorkspace,
} from "../commands/testUtils";
import { leafTitle } from "./workspaceLeaves";
import {
  confirmDeleteEntries,
  createNoteFromQuery,
  openNote,
} from "./workspaceActions";
import { SETTINGS_DEFAULTS } from "../../features/settings/runtime";
import type { LinkKeyRules } from "../../features/vault/runtime";

function presentation() {
  return getAppRuntime()!.app.presentation;
}
function hostPresentation() {
  return getAppRuntime()!.hostPresentation!;
}

const { classifyEntryMock, getFileViewStateMock, trashPathsMock } = vi.hoisted(
  () => ({
    classifyEntryMock: vi.fn(async () => ({
      ok: true,
      value: { document: "markdown", content: "text" },
    })),
    getFileViewStateMock: vi.fn(async () => ({ ok: true, value: null })),
    trashPathsMock: vi.fn(async (_endpoints: unknown, _paths: string[]) => ({
      success: true,
    })),
  }),
);

let linkRules: LinkKeyRules;
beforeAll(async () => {
  const { installRealLinkKeyRules } = await import(
    "../../features/vault/lib/linkRulesTestUtils"
  );
  linkRules = installRealLinkKeyRules();
});

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...original,
    trashPaths: trashPathsMock,
    queries: {
      classify_entry: classifyEntryMock,
      get_file_view_state: getFileViewStateMock,
    },
  };
});

vi.mock("../../features/editor/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../features/editor/runtime")>();
  return {
    ...actual,
    getEditorControllerRegistry: () => ({}),
  };
});

describe("workspaceActions folder:// navigation", () => {
  beforeEach(() => {
    resetEmptyTestWorkspace();
    classifyEntryMock.mockClear();
    getFileViewStateMock.mockClear();
    trashPathsMock.mockClear();
    classifyEntryMock.mockImplementation(async () => ({
      ok: true,
      value: { document: "markdown", content: "text" },
    }));
    presentation().vaultTree.setLinkKeyRules(linkRules);
    vi.spyOn(presentation().vaultTree.refresh, "refresh").mockResolvedValue(
      undefined,
    );
    presentation().vaultTree.store.getState().setTreeNodes([
      {
        kind: "folder",
        name: "projects",
        path: "projects",
        depth: 0,
        childCount: 1,
      },
      {
        kind: "folder",
        name: "v1.0",
        path: "projects/v1.0",
        depth: 1,
        childCount: 0,
      },
      {
        kind: "file",
        name: "alpha.md",
        path: "projects/alpha.md",
        depth: 1,
        childCount: 0,
        leafKind: "markdown",
      },
    ]);
    const viewRegistry = new ViewRegistry();
    (getAppRuntime()!.app as { views: ViewRegistry }).views = viewRegistry;
    viewRegistry.register({
      type: "base",
      name: "Base",
      extensions: [".base"],
      dataMode: "text",
      });
    viewRegistry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md"],
      dataMode: "text",
      priority: "builtin",
      });
  });

  it("opens folder:// in a folder tab, navigates subfolders in-place with history, and opens new tab on mode=tab", async () => {
    const tabId = await openNote("folder://projects");
    expect(tabId).toBeTruthy();
    expect(getTestWorkspace().getAllLeaves()).toHaveLength(1);
    const leaf = getTestWorkspace().getLeafById(tabId!);
    expect(leaf?.state.path).toBe("folder://projects");
    expect(leafTitle(leaf!)).toBe("projects");
    expect(leaf?.viewType).toBe("folder");

    // Open subfolder in a new tab first to ensure sourceTabId still navigates in-place
    const secondTabId = await openNote("projects/v1.0", { mode: "tab" });
    expect(secondTabId).not.toBe(tabId);
    const second = getTestWorkspace().getLeafById(secondTabId!);
    expect(second?.state.path).toBe("folder://projects/v1.0");
    expect(leafTitle(second!)).toBe("v1.0");
    expect(second?.viewType).toBe("folder");

    // In-place drill-down from the first tab stays in tabId and appends history
    const sameId = await openNote("folder://projects/v1.0", {
      mode: "current",
      sourceTabId: tabId!,
    });
    expect(sameId).toBe(tabId);
    const updated = getTestWorkspace().getLeafById(tabId!);
    expect(updated?.state.path).toBe("folder://projects/v1.0");
    expect(leafTitle(updated!)).toBe("v1.0");
    expect(updated?.history.serialize().entries.map((e) => e.path)).toEqual([
      "view://empty",
      "folder://projects",
      "folder://projects/v1.0",
    ]);
  });

  it("inserts an indexed note tab synchronously before any async route work", async () => {
    const pending = openNote("projects/alpha.md", { mode: "tab" });
    const leaf = getTestWorkspace()
      .getAllLeaves()
      .find((candidate) => candidate.state.path === "projects/alpha.md");
    expect(leaf).toBeDefined();
    expect(classifyEntryMock).not.toHaveBeenCalled();
    await expect(pending).resolves.toBe(leaf?.id);
  });

  it("restores the folder view type and drops transient fields across folder -> file -> back", async () => {
    const tabId = await openNote("folder://projects");
    const leaf = getTestWorkspace().getLeafById(tabId!)!;
    await openNote("projects/alpha.md", {
      mode: "current",
      sourceTabId: tabId!,
      line: 12,
    });
    expect(leaf.viewType).toBe("markdown");
    expect(leaf.state.path).toBe("projects/alpha.md");
    expect(leaf.state.line).toBe(12);

    expect(leaf.goBack()).toBe(true);
    expect(leaf.viewType).toBe("folder");
    expect(leaf.state.path).toBe("folder://projects");
    expect(leaf.state.title).toBe("projects");
    expect(leaf.state.line).toBeUndefined();
    expect(leaf.state.subpath).toBeUndefined();

    expect(leaf.goForward()).toBe(true);
    expect(leaf.viewType).toBe("markdown");
    expect(leaf.state.path).toBe("projects/alpha.md");
    expect(leaf.state.line).toBeUndefined();
  });

  it("cancels an in-flight in-place open when the leaf navigates back first", async () => {
    const runtime = getAppRuntime()!;
    const app = runtime.app as {
      endpoints?: { queries: Record<string, unknown> };
    };
    const originalEndpoints = app.endpoints;
    let resolveClassify!: (value: {
      ok: boolean;
      value: { document: string; content: string };
    }) => void;
    app.endpoints = {
      queries: {
        classify_entry: () =>
          new Promise((resolve) => {
            resolveClassify = resolve;
          }),
      },
    };
    try {
      const tabId = await openNote("folder://projects");
      const leaf = getTestWorkspace().getLeafById(tabId!)!;
      const pending = openNote("projects/new-file.md", {
        mode: "current",
        sourceTabId: tabId!,
        line: 5,
      });
      await Promise.resolve();
      expect(typeof resolveClassify).toBe("function");
      expect(leaf.goBack()).toBe(true);
      expect(leaf.state.path).toBe("view://empty");
      resolveClassify({
        ok: true,
        value: { document: "markdown", content: "text" },
      });
      await expect(pending).resolves.toBeNull();
      expect(leaf.state.path).toBe("view://empty");
      expect(leaf.viewType).toBe("empty");
      expect(leaf.canGoForward()).toBe(true);
    } finally {
      app.endpoints = originalEndpoints;
    }
  });

  it("aborts a deferred openNote route when the vault switches mid-flight", async () => {
    const runtime = getAppRuntime()!;
    const app = runtime.app as {
      endpoints?: { queries: Record<string, unknown> };
    };
    const originalEndpoints = app.endpoints;
    let resolveClassify!: (value: {
      ok: boolean;
      value: { document: string; content: string };
    }) => void;
    app.endpoints = {
      queries: {
        classify_entry: () =>
          new Promise((resolve) => {
            resolveClassify = resolve;
          }),
      },
    };
    try {
      const pending = openNote("projects/deferred.md", { mode: "tab" });
      await Promise.resolve();
      expect(typeof resolveClassify).toBe("function");

      const switchedWorkspace = resetTestWorkspace();
      resolveClassify({
        ok: true,
        value: { document: "markdown", content: "text" },
      });

      await expect(pending).resolves.toBeNull();
      expect(
        switchedWorkspace
          .getAllLeaves()
          .some((leaf) => leaf.state.path === "projects/deferred.md"),
      ).toBe(false);
    } finally {
      app.endpoints = originalEndpoints;
    }
  });

  it("confirmDeleteEntries closes deleted leaves and prunes dead history stops", async () => {
    const workspace = getTestWorkspace();
    const surviving = workspace.getLeaf({
      viewType: "folder",
      state: { path: "folder://projects", title: "projects" },
      newTab: true,
    });
    surviving.navigate({
      viewType: "markdown",
      state: { path: "projects/alpha.md", title: "alpha" },
    });
    surviving.navigate({
      viewType: "folder",
      state: { path: "folder://projects", title: "projects" },
    });
    const doomed = workspace.getLeaf({
      viewType: "markdown",
      state: { path: "projects/alpha.md", title: "alpha" },
      newTab: true,
    });
    presentation().vaultExplorer.getState().requestDelete(["projects/alpha.md"], "alpha");
    try {
      await expect(confirmDeleteEntries()).resolves.toBe(true);
      expect(trashPathsMock.mock.calls[0]?.[1]).toEqual(["projects/alpha.md"]);
      expect(workspace.getLeafById(doomed.id)).toBeNull();
      expect(workspace.getLeafById(surviving.id)).toBe(surviving);
      const paths = surviving.history
        .serialize()
        .entries.map((entry) => entry.path);
      expect(paths).not.toContain("projects/alpha.md");
      expect(paths).toContain("folder://projects");
    } finally {
      presentation().vaultExplorer.getState().clearDeleteConfirm();
    }
  });

  it("confirmDeleteEntries includes orphan attachments only when opted in", async () => {
    const asset = {
      path: "assets/diagram.png",
      file_name: "diagram.png",
      file_type: "image" as const,
      mime_type: "image/png",
      size_bytes: 128,
      content_hash: "",
      modified_at: 0,
      width: null,
      height: null,
      embeds_by: ["projects/alpha.md"],
      linked_by: [],
    };
    const explorer = presentation().vaultExplorer.getState();
    explorer.requestDelete(["projects/alpha.md"], "alpha.md");
    explorer.setPendingOrphanAssets(["projects/alpha.md"], [asset]);
    try {
      await expect(confirmDeleteEntries()).resolves.toBe(true);
      expect(trashPathsMock.mock.calls[0]?.[1]).toEqual(["projects/alpha.md"]);

      trashPathsMock.mockClear();
      explorer.requestDelete(["projects/alpha.md"], "alpha.md");
      explorer.setPendingOrphanAssets(["projects/alpha.md"], [asset]);
      explorer.setDeleteOrphanAssets(true);
      await expect(confirmDeleteEntries()).resolves.toBe(true);
      expect(trashPathsMock.mock.calls[0]?.[1]).toEqual([
        "projects/alpha.md",
        "assets/diagram.png",
      ]);
    } finally {
      presentation().vaultExplorer.getState().clearDeleteConfirm();
    }
  });

  it("reconcileRestoredTabs keeps existing folder:// tabs and prunes deleted folders", () => {
    const workspace = getTestWorkspace();
    const kept = workspace.getLeaf({
      viewType: "folder",
      state: { path: "folder://projects", title: "projects" },
      newTab: true,
    });
    const gone = workspace.getLeaf({
      viewType: "folder",
      state: { path: "folder://deleted", title: "deleted" },
      newTab: true,
    });

    reconcileRestoredTabs(presentation().vaultTree.store.getState().treeNodes);

    expect(workspace.getLeafById(kept.id)).not.toBeNull();
    expect(workspace.getLeafById(gone.id)).toBeNull();
  });

  it("reconcileRestoredTabs prunes missing paths from surviving leaves' history", () => {
    const workspace = getTestWorkspace();
    const kept = workspace.getLeaf({
      viewType: "folder",
      state: { path: "folder://projects", title: "projects" },
      newTab: true,
    });
    kept.navigate({
      viewType: "markdown",
      state: { path: "projects/gone.md", title: "gone" },
    });
    kept.navigate({
      viewType: "folder",
      state: { path: "folder://projects", title: "projects" },
    });

    reconcileRestoredTabs(presentation().vaultTree.store.getState().treeNodes);

    expect(workspace.getLeafById(kept.id)).toBe(kept);
    const paths = kept.history.serialize().entries.map((entry) => entry.path);
    expect(paths).not.toContain("projects/gone.md");
    expect(paths).toContain("folder://projects");
  });
});

function installCreateEndpoints(
  createNote: (...args: unknown[]) => Promise<unknown>,
): () => void {
  const app = getAppRuntime()!.app as { endpoints?: unknown };
  const previous = app.endpoints;
  app.endpoints = {
    queries: {
      create_note: createNote,
      classify_entry: classifyEntryMock,
      get_file_view_state: getFileViewStateMock,
    },
  };
  return () => {
    app.endpoints = previous;
  };
}

describe("createNoteFromQuery", () => {
  let refreshSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetTestWorkspace();
    presentation().vaultTree.setLinkKeyRules(linkRules);
    refreshSpy = vi
      .spyOn(presentation().vaultTree.refresh, "refresh")
      .mockResolvedValue(undefined);
    hostPresentation().settingsData.replaceValues({ ...SETTINGS_DEFAULTS });
    const viewRegistry = new ViewRegistry();
    (getAppRuntime()!.app as { views: ViewRegistry }).views = viewRegistry;
    viewRegistry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md"],
      dataMode: "text",
      priority: "builtin",
    });
  });

  it("creates an unresolved target at the vault root and opens it in edit mode with the requested subpath and leaf mode", async () => {
    const createNote = vi.fn(async () => ({
      ok: true,
      value: { path: "Missing.md", name: "Missing" },
    }));
    const restore = installCreateEndpoints(createNote);
    try {
      const leavesBefore = getTestWorkspace().getAllLeaves().length;
      await expect(
        createNoteFromQuery("Missing", {
          sourcePath: "projects/Alpha.md",
          subpath: "Heading",
          mode: "tab",
        }),
      ).resolves.toBe(true);
      expect(createNote).toHaveBeenCalledWith({
        name: "Missing.md",
        parent: null,
      });
      expect(getTestWorkspace().getAllLeaves().length).toBe(leavesBefore + 1);
      const leaf = getTestWorkspace()
        .getAllLeaves()
        .find((candidate) => candidate.state.path === "Missing.md");
      expect(leaf?.state.viewMode).toBe("edit");
      expect(leaf?.state.subpath).toBe("Heading");
      expect(refreshSpy).toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it.each([
    ["vault-root", null],
    ["same-folder", "projects"],
    ["specified-folder", null],
    ["not-a-real-location", null],
  ] as const)(
    "resolves defaultNoteLocation %s to parent %s",
    async (location, parent) => {
      hostPresentation().settingsData.replaceValues({
        ...SETTINGS_DEFAULTS,
        defaultNoteLocation: location,
      });
      const createNote = vi.fn(async () => ({
        ok: true,
        value: { path: "Missing.md", name: "Missing" },
      }));
      const restore = installCreateEndpoints(createNote);
      try {
        await createNoteFromQuery("Missing", {
          sourcePath: "projects/Alpha.md",
          mode: "tab",
        });
        expect(createNote).toHaveBeenCalledWith({
          name: "Missing.md",
          parent,
        });
      } finally {
        restore();
      }
    },
  );

  it("resolves a leading / target from the vault root", async () => {
    const createNote = vi.fn(async () => ({
      ok: true,
      value: { path: "Rooted.md", name: "Rooted" },
    }));
    const restore = installCreateEndpoints(createNote);
    try {
      await createNoteFromQuery("/Rooted", {
        sourcePath: "projects/Alpha.md",
        mode: "tab",
      });
      expect(createNote).toHaveBeenCalledWith({
        name: "Rooted.md",
        parent: null,
      });
    } finally {
      restore();
    }
  });

  it.each([
    ["./Nested/Note", "projects/Nested/Note.md"],
    ["../Sibling", "Sibling.md"],
    ["Nested\\Note", "Nested/Note.md"],
  ])(
    "resolves the relative target %s against the source note",
    async (target, name) => {
      const createNote = vi.fn(async () => ({
        ok: true,
        value: { path: name, name: "Missing" },
      }));
      const restore = installCreateEndpoints(createNote);
      try {
        await createNoteFromQuery(target, {
          sourcePath: "projects/Alpha.md",
          mode: "tab",
        });
        expect(createNote).toHaveBeenCalledWith({ name, parent: null });
      } finally {
        restore();
      }
    },
  );

  it("does not re-parent a source-relative target under same-folder", async () => {
    hostPresentation().settingsData.replaceValues({
      ...SETTINGS_DEFAULTS,
      defaultNoteLocation: "same-folder",
    });
    const createNote = vi.fn(async () => ({
      ok: true,
      value: { path: "projects/Missing.md", name: "Missing" },
    }));
    const restore = installCreateEndpoints(createNote);
    try {
      await createNoteFromQuery("./Missing", {
        sourcePath: "projects/Alpha.md",
      });
      // The relative target is already resolved against the source folder;
      // re-parenting would create projects/projects/Missing.md.
      expect(createNote).toHaveBeenCalledWith({
        name: "projects/Missing.md",
        parent: null,
      });
    } finally {
      restore();
    }
  });

  it("strips the escape before an alias pipe instead of creating a trailing backslash path", async () => {
    const createNote = vi.fn(async () => ({
      ok: true,
      value: { path: "Missing.md", name: "Missing" },
    }));
    const restore = installCreateEndpoints(createNote);
    try {
      await createNoteFromQuery("Missing\\|Alias", {
        sourcePath: "projects/Alpha.md",
      });
      expect(createNote).toHaveBeenCalledWith({
        name: "Missing.md",
        parent: null,
      });
    } finally {
      restore();
    }
  });

  it.each(["", "   ", "/", "a/../b", "bad*name", "|Alias", "#Heading"])(
    "rejects %j with a notice and creates nothing",
    async (target) => {
      const createNote = vi.fn();
      const restore = installCreateEndpoints(createNote);
      const notice = vi.fn();
      try {
        await expect(
          createNoteFromQuery(target, { notice }),
        ).resolves.toBe(false);
        expect(createNote).not.toHaveBeenCalled();
        expect(notice).toHaveBeenCalledTimes(1);
      } finally {
        restore();
      }
    },
  );

  it("surfaces a failed create mutation as a notice, not a silent open", async () => {
    const createNote = vi.fn(async () => ({
      ok: false,
      error: { code: "validation", message: "already exists" },
    }));
    const restore = installCreateEndpoints(createNote);
    const notice = vi.fn();
    try {
      await expect(
        createNoteFromQuery("Missing", { notice }),
      ).resolves.toBe(false);
      expect(notice).toHaveBeenCalledWith(
        expect.stringContaining('Could not create note "Missing"'),
      );
    } finally {
      restore();
    }
  });
});
