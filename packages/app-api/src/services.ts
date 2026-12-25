import type { DirectTransport, EndpointTables } from "@workspace/platform";
import type {
  CreateNoteFromQueryOptions,
  EntryFacts,
  FileChangeBatch,
  OpenNoteOptions,
  PastePolicy,
  PastedImageData,
  PathMove,
  RenameResult,
  ViewLinkTarget,
} from "./domain";
import type { DocumentAuthority } from "./document/authority";
import type { ViewStateRegistry } from "./viewStateRegistry";
import type { ViewRegistryService } from "./host";
import type { ResolvedViewDescriptor } from "./views";

export interface GraphLeafHandleLike {
  startProgression: () => void;
  startRadialProgression: () => void;
}

export interface GraphSessionCallResultLike<T> {
  readonly ok: true;
  readonly stale: false;
  readonly value: T;
}

export interface GraphSessionStaleResultLike {
  readonly ok: false;
  readonly stale: true;
}

export interface GraphSessionServiceLike {
  createSession(leafId: string): string;
  getSessionId(leafId: string): string | undefined;
  open(
    sessionId: string,
    args: Record<string, unknown>,
  ): Promise<GraphSessionCallResultLike<Uint8Array> | GraphSessionStaleResultLike>;
  step(
    sessionId: string,
    args: Record<string, unknown>,
  ): Promise<GraphSessionCallResultLike<Uint8Array> | GraphSessionStaleResultLike>;
  close(sessionId: string): Promise<boolean>;
  closeLeaf(leafId: string): Promise<boolean>;
  registerLeaf(tabId: string, handle: GraphLeafHandleLike): { dispose: () => void };
  getLeafHandle(tabId: string | undefined): GraphLeafHandleLike | undefined;
}

export interface ViewServices {
  endpoints?: EndpointTables;
  directTransport?: DirectTransport;
  openNote: (path: string, options?: OpenNoteOptions) => Promise<string | null>;
  createNoteFromQuery?: (
    name: string,
    options?: CreateNoteFromQueryOptions,
  ) => Promise<boolean>;
  clearRenameOnOpen?: (tabId: string) => void;
  findLinkTarget: (
    name: string,
    sourcePath?: string,
  ) => ViewLinkTarget | undefined;
  revealFolder: (relPath: string) => void;
  listFolders?: () => string[];
  getOpenTabIds: () => Set<string>;
  getOpenTabPaths: () => Set<string>;
  getTabInfo: (tabId: string) => { path: string; title: string } | null;
  onTabStructureChanged: (cb: () => void) => () => void;
  onFileChanged?: (handler: (batch: FileChangeBatch) => void) => () => void;
  onVaultLinksChanged?: (cb: () => void) => () => void;
  onVaultChanged?: (cb: () => void) => () => void;
  onVaultTreeChanged?: (handler: () => void) => () => void;
  setTabViewState?: (tabId: string, state: unknown) => void;
  scheduleWorkspaceSave?: () => void;
  persistFileViewState?: (path: string, state: unknown) => void;
  getActiveNote?: () => { path: string; name: string } | null;
  onActiveNoteChanged?: (
    cb: (note: { path: string; name: string } | null) => void,
  ) => () => void;
  isActiveEditorLeaf?: (leafId: string | undefined) => boolean;
  vaultPath: string | null;
  isIndexing?: () => boolean;
  onIndexingSettled?: (handler: () => void) => () => void;
  renameNote: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
  resolveAsset?: (target: string, sourcePath?: string) => string | null;
  openInSystem?: (path: string) => void;
  getDrawingSvg?: (
    path: string,
    sourcePath?: string,
  ) => Promise<string | null>;
  readPreviewText?: (path: string) => Promise<string>;
  classifyEntry?: (path: string) => Promise<EntryFacts>;
  openSearch?: (query: string) => void;
  getPastePolicy?: () => PastePolicy;
  flushNoteIfDirty?: (path: string) => Promise<void>;
  reloadNote?: (path: string) => void;
  isMermaidTrusted?: () => boolean;
  trustMermaidVault?: () => void;
  refreshVaultTree?: () => Promise<void>;
  runPathMove?: (applyMove: () => Promise<PathMove[]>) => Promise<void>;
  readPasteImage?: () => Promise<PastedImageData | null>;
  getPluginExtensions?: () => unknown[];
  subscribePluginExtensions?: (callback: () => void) => () => void;
  emitLifecycleEvent?: (eventName: string, payload: unknown) => void;
  showNotice?: (message: string, timeoutMs?: number) => void;
  documentAuthority?: DocumentAuthority;
  viewStates?: ViewStateRegistry;
  graphSessions?: GraphSessionServiceLike;
  views?: Pick<ViewRegistryService, "get" | "viewTypeForPath">;
}

export type AppApiResolvedViewDescriptor = ResolvedViewDescriptor;
