import type { App } from "../app";
import {
  initWorkspaceCommandRecents,
  type WorkspaceCommandRecentsController,
} from "./workspaceCommandRecents";
import {
  initWorkspacePins,
  type WorkspacePinsController,
} from "./workspacePins";

export interface WorkspaceCommandsPresentation {
  readonly pins: WorkspacePinsController;
  readonly recents: WorkspaceCommandRecentsController;
  clearRecents(): void;
  dispose(): void;
}

/** Runtime-owned command pins/recents state; disposal clears both adapters. */
export function createWorkspaceCommandsPresentation(
  onPersist: () => void,
): WorkspaceCommandsPresentation {
  const pins = initWorkspacePins([], onPersist);
  const recents = initWorkspaceCommandRecents([], onPersist);
  let disposed = false;
  return {
    pins,
    recents,
    clearRecents: () => recents.clear(),
    dispose(): void {
      if (disposed) return;
      disposed = true;
      pins.dispose();
      recents.dispose();
    },
  };
}

/** Live state injected into the clean v5 workspace save payload. */
export function readWorkspaceSaveState(
  app: App,
  commands: WorkspaceCommandsPresentation,
) {
  return {
    pinnedCommands: commands.pins.getPinned(),
    commandRecents: commands.recents.getRecent(),
    openFolders: app.presentation.vaultTree.store.getState().openFolders,
    recentFiles: [...app.recents.paths],
    recentTemplates:
      app.presentation.templates.recents.getState().recentTemplates,
  };
}
