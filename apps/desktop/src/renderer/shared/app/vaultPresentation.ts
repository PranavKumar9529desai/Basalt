import { clearRecentCommands } from "@workspace/commands/pure";
import {
  createNoteIOCache,
  createEditorStatusStore,
  createLightboxStore,
  createRenameSignalStore,
  createTableCursorStore,
  type EditorStatusStore,
  type LightboxStore,
  type NoteIOCache,
  type RenameSignalStore,
  type TableCursorStore,
} from "../../features/editor/runtime";
import { createExportStore, type ExportStore } from "../../features/export/runtime";
import {
  createOnboardingPresentation,
  type OnboardingPresentation,
} from "../../features/onboarding/runtime";
import {
  createPluginsStore,
  type PluginsStore,
  type PluginsStoreDeps,
} from "../../features/plugins/runtime";
import { createTaskModalStore, type TaskModalStore } from "../../features/tasks/runtime";
import {
  createTemplatesPresentation,
  type TemplatesPresentation,
} from "../../features/templates/runtime";
import {
  createVaultExplorerStore,
  createVaultModalStore,
  createVaultTreePresentation,
  type VaultExplorerStore,
  type VaultModalStore,
  type VaultTreePresentation,
} from "../../features/vault/runtime";
import {
  createBookmarksPresentation,
  type BookmarksPresentation,
} from "../../features/bookmarks/runtime";
import { getAppRuntime } from "../actions/appRuntimeRef";
import {
  createClosedLeavesTracker,
  type ClosedLeavesTracker,
} from "../actions/closedLeaves";

export interface PluginsPresentation {
  readonly store: PluginsStore;
  configureResolver(
    resolve: ((promptId: number, value: string | null) => Promise<void>) | null,
  ): void;
}

export interface VaultPresentation {
  readonly noteIoCache: NoteIOCache;
  readonly editorStatus: EditorStatusStore;
  readonly tableCursor: TableCursorStore;
  readonly renameSignal: RenameSignalStore;
  readonly lightbox: LightboxStore;
  readonly exportStore: ExportStore;
  readonly onboarding: OnboardingPresentation;
  readonly plugins: PluginsPresentation;
  readonly taskModal: TaskModalStore;
  readonly templates: TemplatesPresentation;
  readonly vaultTree: VaultTreePresentation;
  readonly vaultModal: VaultModalStore;
  readonly vaultExplorer: VaultExplorerStore;
  readonly bookmarks: BookmarksPresentation;
  readonly closedLeaves: ClosedLeavesTracker;
  /** Monotonic counter for in-place open requests (newest wins). */
  nextOpenRequestId(): number;
  isLatestOpenRequest(requestId: number): boolean;
  nextStatsRefreshToken(): number;
  isLatestStatsRefreshToken(token: number): boolean;
  reset(): void;
  dispose(): void;
}

/**
 * Vault-lifetime presentation bundle owned by one `App`/runtime: every store
 * is a signal-backed instance constructed here, reset through the vault reset
 * registry, and disposed with the runtime.
 */
export function createVaultPresentation(): VaultPresentation {
  const noteIoCache = createNoteIOCache();
  const editorStatus = createEditorStatusStore();
  const tableCursor = createTableCursorStore();
  const renameSignal = createRenameSignalStore();
  const lightbox = createLightboxStore();
  const exportStore = createExportStore();
  const onboarding = createOnboardingPresentation();
  const pluginDeps: PluginsStoreDeps = {};
  const pluginsStore = createPluginsStore(pluginDeps);
  const taskModal = createTaskModalStore();
  const templates = createTemplatesPresentation();
  const vaultTree = createVaultTreePresentation();
  const vaultModal = createVaultModalStore();
  const vaultExplorer = createVaultExplorerStore();
  const bookmarks = createBookmarksPresentation();
  const closedLeaves = createClosedLeavesTracker();
  let latestOpenRequest = 0;
  let latestStatsRefreshToken = 0;

  return {
    noteIoCache,
    editorStatus,
    tableCursor,
    renameSignal,
    lightbox,
    exportStore,
    onboarding,
    plugins: {
      store: pluginsStore,
      configureResolver(resolve): void {
        pluginDeps.resolvePromptResult = resolve ?? undefined;
      },
    },
    taskModal,
    templates,
    vaultTree,
    vaultModal,
    vaultExplorer,
    bookmarks,
    closedLeaves,
    nextOpenRequestId(): number {
      latestOpenRequest += 1;
      return latestOpenRequest;
    },
    isLatestOpenRequest(requestId: number): boolean {
      return requestId === latestOpenRequest;
    },
    nextStatsRefreshToken(): number {
      latestStatsRefreshToken += 1;
      return latestStatsRefreshToken;
    },
    isLatestStatsRefreshToken(token: number): boolean {
      return token === latestStatsRefreshToken;
    },
    reset(): void {
      noteIoCache.reset();
      editorStatus.getState().clearStats();
      tableCursor.getState().setTableCursor(null);
      lightbox.getState().closeLightbox();
      exportStore.getState().close();
      onboarding.controller.reset();
      templates.reset();
      pluginsStore.getState().reset();
      taskModal.getState().close();
      vaultModal.getState().reset();
      vaultExplorer.getState().reset();
      vaultTree.store.getState().reset();
      bookmarks.reset();
      clearRecentCommands();
    },
    dispose(): void {
      noteIoCache.reset();
      vaultTree.dispose();
      onboarding.dispose();
      bookmarks.dispose();
      closedLeaves.dispose();
      pluginsStore.getState().reset();
    },
  };
}

/** Resolve the active vault runtime's presentation bundle. */
export function getVaultPresentation(): VaultPresentation {
  const runtime = getAppRuntime();
  const presentation = runtime?.app?.presentation;
  if (!presentation) {
    throw new Error(
      "Vault presentation is not available: no active vault runtime.",
    );
  }
  return presentation;
}

export function getOptionalVaultPresentation(): VaultPresentation | null {
  return getAppRuntime()?.app?.presentation ?? null;
}
