import { DisposableStore } from "@workspace/utils";
import { useSettingsStore } from "../../features/settings";
import { selectActiveTab, useRecentsStore, useTabsStore } from "../../features/tabs";
import { setTaskContext } from "../../features/tasks";
import {
  refreshVaultTree,
  setActiveVaultSortOrder,
  useIndexingStore,
  useVaultTreeStore,
  type BootResult,
  type FileSortOrder,
} from "../../features/vault";
import { startEditorContextSync } from "../actions/activeEditor";
import { getActiveNote } from "../hooks/useActiveNote";
import { workspacePersistence } from "../services/workspacePersistence";
import { registerShellCommands } from "./shellCommands";
import { startPluginBridge } from "./pluginBridge";
import { startPluginExtensionSync } from "./pluginExtensionSync";

let activeRuntime: DisposableStore | null = null;
let activeVaultPath: string | null = null;

function installRecentsTracking(): { dispose: () => void } {
  const pushActivePath = () => {
    const activeTab = selectActiveTab(useTabsStore.getState());
    if (activeTab?.path) {
      useRecentsStore.getState().pushRecent(activeTab.path);
    }
  };

  pushActivePath();

  const unsubTabs = useTabsStore.subscribe(
    (s) => selectActiveTab(s)?.path ?? null,
    (path) => {
      if (path) {
        useRecentsStore.getState().pushRecent(path);
      }
    },
  );

  const unsubTree = useVaultTreeStore.subscribe(
    (s) => s.treeNodes,
    (treeNodes) => {
      useRecentsStore
        .getState()
        .pruneRecents(
          treeNodes.filter((n) => n.kind === "file").map((n) => n.path),
        );
    },
  );

  return {
    dispose: () => {
      unsubTabs();
      unsubTree();
    },
  };
}

export function disposeWorkspaceRuntime(): void {
  if (!activeRuntime) return;
  activeRuntime.dispose();
  activeRuntime = null;
  activeVaultPath = null;
}

export function startWorkspaceRuntime(boot: BootResult): void {
  disposeWorkspaceRuntime();
  if (!boot.vault_path) return;

  const store = new DisposableStore();
  activeRuntime = store;
  activeVaultPath = boot.vault_path;

  store.add(workspacePersistence.installSubscriptions());
  store.add(installRecentsTracking());
  store.add({ dispose: startEditorContextSync() });
  setTaskContext({
    getActivePath: () => getActiveNote()?.path ?? null,
  });
  store.add(startPluginExtensionSync());
  store.add(startPluginBridge());
  store.add(registerShellCommands());
  store.add({
    dispose: useSettingsStore.subscribe(
      (s) => (s.values.fileSortOrder ?? "name-asc") as FileSortOrder,
      (sortOrder, prevSortOrder) => {
        if (sortOrder === prevSortOrder) return;
        setActiveVaultSortOrder(sortOrder);
        void refreshVaultTree({ sortOrder, sortOnly: true });
      },
    ),
  });
  setActiveVaultSortOrder(
    (useSettingsStore.getState().values.fileSortOrder ?? "name-asc") as FileSortOrder,
  );
  let wasComplete = useIndexingStore.getState().isComplete;
  store.add({
    dispose: useIndexingStore.subscribe((s) => {
      if (s.isComplete === wasComplete) return;
      wasComplete = s.isComplete;
      if (!s.isComplete) return;
      const sortOrder = (useSettingsStore.getState().values.fileSortOrder ??
        "name-asc") as FileSortOrder;
      if (sortOrder.startsWith("mtime-") || sortOrder.startsWith("ctime-")) {
        void refreshVaultTree({ sortOrder, sortOnly: true });
      }
    }),
  });
}

export function getActiveWorkspaceRuntimeVault(): string | null {
  return activeVaultPath;
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposeWorkspaceRuntime();
  });
}
