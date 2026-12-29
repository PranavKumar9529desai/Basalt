import type { IDisposable } from "@workspace/utils/pure";
import {
  createCommandService,
  defineCommands,
  type CommandDeclaration,
  type CommandDeclarationServices,
} from "@workspace/commands/pure";
import { createCommandDeclarationServices, createKeybindingService } from "@workspace/keybindings/pure";
import { createClipboardService } from "../services/clipboardService";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions } from "@workspace/editor";
import {
  EditorControllerRegistry,
  getEditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "../../features/editor/runtime";
import { Workspace } from "../../features/workspace";
import type { FlatTreeNode } from "../../features/vault";
import { clearAppRuntime, setAppRuntime } from "../actions/appRuntimeRef";
import { createWorkspaceEventSink, EventBus } from "../app";
import { createHostPresentation } from "../app/hostPresentation";
import { createVaultPresentation } from "../app/vaultPresentation";
import { leafPath } from "../actions/workspaceLeaves";

export const DEFAULT_ACTIVE_NOTE = "projects/Alpha.md";

export const testCommandService = createCommandService();
export const testKeybindingService = createKeybindingService({
  commands: testCommandService,
});
export const testCommandDeclarationServices = createCommandDeclarationServices(
  testCommandService,
  testKeybindingService,
);

export function declareForTest(
  declarations: CommandDeclaration[],
  services: CommandDeclarationServices = {
    service: testCommandService,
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
  getEditorControllerRegistry()?.clear?.();
  if (testWorkspace) {
    testWorkspace.dispose();
    testWorkspace = null;
  }
  clearAppRuntime();
  const editors = new EditorControllerRegistry();
  setEditorControllerRegistryForTest(editors);
  const events = new EventBus();
  const workspace = new Workspace({
    views: { isNavigation: (type) => type !== "empty" },
    events: createWorkspaceEventSink(events),
  });
  workspace.hydrate({
    version: 5,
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
  const presentation = createVaultPresentation();
  presentation.closedLeaves.track(workspace, events);
  presentation.bookmarks.configure({
    getVaultPath: () => "/vault",
    getTransport: () => ({}) as never,
  });
  const hostPresentation = createHostPresentation();
  setAppRuntime({
    hostPresentation,
    app: {
      presentation,
      events,
      editorControllers: editors,
      commands: testCommandService,
      keymap: testKeybindingService,
      clipboard: createClipboardService({
        getEndpoints: () => ({} as never),
      }),
      // Mirrors the production wiring: one barrier drains editor tabs
      // through their registry.
      documentAuthority: {
        flushAll: async () => {
          const controllers: Array<
            Parameters<Parameters<EditorControllerRegistry["forEach"]>[0]>[0]
          > = [];
          editors.forEach((controller) => controllers.push(controller));
          const remaining: string[] = [];
          for (const controller of controllers) {
            for (const path of controller.getDirtyDocPaths?.() ?? []) {
              await controller.executeSave?.(path);
              if (controller.isPathDirty?.(path)) remaining.push(path);
            }
          }
          return remaining;
        },
        rekey: () => {},
      },
    } as never,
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
  return workspace;
}

/** The current test workspace, creating the default one on first use. */
export function getTestWorkspace(): Workspace {
  return testWorkspace ?? resetTestWorkspace();
}

/** Drop the test runtime (vaultPath-less state) without disposing leaves. */
export function clearTestWorkspace(): void {
  getEditorControllerRegistry()?.clear?.();
  setEditorControllerRegistryForTest(null);
  clearAppRuntime();
  testWorkspace?.dispose();
  testWorkspace = null;
}

/** Mount a CodeMirror view registered as the active editor for `leafId`. */
export function mountActiveEditor(doc: string, leafId: string): EditorView {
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
    EditorControllerRegistry["register"]
  >[1];
  const workspace = getTestWorkspace();
  const editors = getEditorControllerRegistry()!;
  editors.register(workspace.activeLeaf?.id ?? leafId, fakeController);
  return view;
}

/**
 * Register a fake editor controller under the active leaf id (the only key
 * `resolveActiveController` reads), or under `leafId` with no active leaf.
 */
export function registerTestEditor(
  leafId: string,
  controller: Parameters<EditorControllerRegistry["register"]>[1],
): void {
  const editors = getEditorControllerRegistry()!;
  const active = getTestWorkspace().activeLeaf;
  editors.register(active ? active.id : leafId, controller);
}

/** Unregister the fake active editor under the active leaf id. */
export function unregisterTestEditor(leafId: string): void {
  const editors = getEditorControllerRegistry();
  editors?.unregister?.(leafId);
  const active = getTestWorkspace().activeLeaf;
  if (active) editors?.unregister?.(active.id);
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
