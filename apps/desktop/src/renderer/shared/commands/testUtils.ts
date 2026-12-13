import type { IDisposable } from "@workspace/utils";
import {
  commandService,
  defineCommands,
  type CommandDeclaration,
  type CommandDeclarationServices,
} from "@workspace/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "@workspace/editor";
import { editorControllerRegistry } from "../../features/editor";
import { Workspace } from "../../features/workspace";
import type { FlatTreeNode } from "../../features/vault";
import { clearAppRuntime, setAppRuntime } from "../actions/appRuntimeRef";
import { leafPath, paneIdOfLeaf } from "../actions/workspaceLeaves";
import { trackClosedLeaves } from "../actions/closedLeaves";

export const DEFAULT_ACTIVE_NOTE = "projects/Alpha.md";

export function declareForTest(
  declarations: CommandDeclaration[],
  services: CommandDeclarationServices = {
    service: commandService,
    keybindings: { register: () => ({ dispose: () => {} }) },
  },
): IDisposable {
  return defineCommands(declarations, services);
}

let testWorkspace: Workspace | null = null;

/**
 * (Re)create the imperative workspace the command tests drive: one main
 * pane holding a single markdown leaf for `DEFAULT_ACTIVE_NOTE`, registered
 * as the live app runtime. Returns the workspace so tests can assert leaf
 * state directly.
 */
export function resetTestWorkspace(): Workspace {
  editorControllerRegistry.clear?.();
  if (testWorkspace) {
    testWorkspace.dispose();
    testWorkspace = null;
  }
  clearAppRuntime();
  const workspace = new Workspace();
  workspace.hydrate({
    version: 4,
    main: {
      id: "test-pane-main",
      type: "tabs",
      currentTab: 0,
      children: [
        {
          id: "test-leaf-main",
          type: "leaf",
          state: {
            type: "markdown",
            state: { path: DEFAULT_ACTIVE_NOTE, title: DEFAULT_ACTIVE_NOTE },
          },
        },
      ],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: 300,
      children: [],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: 300,
      children: [],
    },
    active: "test-leaf-main",
  });
  trackClosedLeaves(workspace);
  setAppRuntime({
    app: undefined as never,
    workspace,
    vaultPath: "/vault",
    flush: async () => "clean",
    dispose: () => {},
  });
  testWorkspace = workspace;
  return workspace;
}

/**
 * (Re)create the test workspace with NO active note: one empty leaf in the
 * main pane. For guard tests that assert unavailability before a note opens.
 */
export function resetEmptyTestWorkspace(): Workspace {
  const workspace = resetTestWorkspace();
  for (const leaf of workspace.getAllLeaves()) workspace.closeLeaf(leaf);
  workspace.getLeaf({
    viewType: "empty",
    state: { path: "view://empty", title: "New tab" },
    newTab: true,
  });
  return workspace;
}

/** The current test workspace, creating the default one on first use. */
export function getTestWorkspace(): Workspace {
  return testWorkspace ?? resetTestWorkspace();
}

/** Drop the test runtime (vaultPath-less state) without disposing leaves. */
export function clearTestWorkspace(): void {
  editorControllerRegistry.clear?.();
  clearAppRuntime();
  testWorkspace?.dispose();
  testWorkspace = null;
}

/** Mount a CodeMirror view registered as the active editor for `paneId`. */
export function mountActiveEditor(doc: string, paneId: string): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: createEditorExtensions({}),
    }),
    parent,
  });
  const fakeController = { getView: () => view } as unknown as Parameters<
    typeof editorControllerRegistry.register
  >[1];
  const workspace = getTestWorkspace();
  const activePaneId = workspace.activeLeaf
    ? paneIdOfLeaf(workspace.activeLeaf)
    : paneId;
  editorControllerRegistry.register(activePaneId, fakeController);
  if (paneId !== activePaneId) {
    editorControllerRegistry.register(paneId, fakeController);
  }
  if (workspace.activeLeaf) {
    editorControllerRegistry.register(workspace.activeLeaf.id, fakeController);
  }
  return view;
}

/**
 * Register a fake editor controller under its alias, the real pane key, and
 * the active leaf id (the key `resolveActiveController` reads first).
 */
export function registerTestEditor(
  paneId: string,
  controller: Parameters<typeof editorControllerRegistry.register>[1],
): void {
  editorControllerRegistry.register(paneId, controller);
  const active = getTestWorkspace().activeLeaf;
  if (active) {
    editorControllerRegistry.register(paneIdOfLeaf(active), controller);
    editorControllerRegistry.register(active.id, controller);
  }
}

/** Unregister the fake active editor under its alias, pane, and leaf keys. */
export function unregisterTestEditor(paneId: string): void {
  editorControllerRegistry.unregister?.(paneId);
  const active = getTestWorkspace().activeLeaf;
  if (active) {
    editorControllerRegistry.unregister?.(paneIdOfLeaf(active));
    editorControllerRegistry.unregister?.(active.id);
  }
}

export function note(path: string): FlatTreeNode {
  const parts = path.split("/");
  return {
    name: parts[parts.length - 1] ?? path,
    path,
    kind: "file",
    depth: parts.length - 1,
    childCount: 0,
    leafKind: "markdown",
  };
}

/** Open a tab-like leaf in the active pane; returns the leaf id. */
export function openTabForTest(input: {
  path: string;
  title?: string;
  viewType?: string;
}): string {
  const workspace = getTestWorkspace();
  const leaf = workspace.getLeaf({
    viewType: input.viewType ?? "markdown",
    state: { path: input.path, ...(input.title ? { title: input.title } : {}) },
    newTab: true,
  });
  return leaf.id;
}

export function openActiveNote(path = DEFAULT_ACTIVE_NOTE): string {
  const workspace = getTestWorkspace();
  const active = workspace.activeLeaf;
  if (active && !active.pinned) {
    active.setViewState(
      {
        type: "markdown",
        state: { ...active.state, path, title: path },
      },
      { pushHistory: false },
    );
    active.setTitle(path);
    workspace.revealLeaf(active);
    return active.id;
  }
  return openTabForTest({ path, viewType: "markdown" });
}

export function activePath(): string | undefined {
  const active = getTestWorkspace().activeLeaf;
  return active ? leafPath(active) : undefined;
}
