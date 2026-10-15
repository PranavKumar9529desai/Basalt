import { invoke } from "@tauri-apps/api/core";
import { getPinnedCommands, setPinnedStorageAdapter } from "@workspace/commands";

let currentPinned: string[] = [];

export function initWorkspacePins(initialPinned?: unknown): void {
  if (Array.isArray(initialPinned)) {
    currentPinned = initialPinned.filter((id): id is string => typeof id === "string");
  } else {
    currentPinned = getPinnedCommands();
  }

  setPinnedStorageAdapter({
    getPinned: () => currentPinned,
    setPinned: (ids) => {
      currentPinned = [...ids];
      void invoke("set_workspace_key", {
        key: "pinnedCommands",
        value: currentPinned,
      }).catch((error) => {
        console.error("[commands] failed to persist pinned commands to workspace.redb:", error);
      });
    },
  });
}
