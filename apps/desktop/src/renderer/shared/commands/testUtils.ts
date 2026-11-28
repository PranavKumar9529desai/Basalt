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
import { findLeaf, useTabsStore } from "../../features/tabs";
import type { FlatTreeNode } from "../../features/vault";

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
  useTabsStore.setState({ activePaneId: paneId });
  editorControllerRegistry.register(paneId, fakeController);
  return view;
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

export function openActiveNote(path = DEFAULT_ACTIVE_NOTE): string {
  return useTabsStore.getState().openTab({
    path,
    title: path,
    viewType: "markdown",
  });
}

export function activePath(): string | undefined {
  const state = useTabsStore.getState();
  const leaf = findLeaf(state.root, state.activePaneId);
  const id = leaf?.tabGroup.activeTabId;
  return id ? state.tabs[id]?.path : undefined;
}
