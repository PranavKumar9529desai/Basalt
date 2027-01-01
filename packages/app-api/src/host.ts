import type {
  AppUpdateSnapshot,
  DirectTransport,
  EndpointTables,
  TransportErrorCode,
} from "@workspace/platform";
import type {
  DisposableStore,
  Event,
  IDisposable,
  ReadonlySignal,
} from "@workspace/utils/pure";
import type {
  AssociationMap,
  EntryFacts,
  FileChangeBatch,
  Route,
} from "./domain";
import type { DocumentAuthority } from "./document/authority";
import type {
  AcquireOptions,
  DocumentLease,
  DocumentRev,
  LeafAdapter,
} from "./document/types";
import type {
  IndexingProgressPayload,
  SettingsChangedPayload,
  VaultRevisionPayload,
} from "./events";
import type { EventBus } from "./events";
import type { ViewStateRegistry } from "./viewStateRegistry";
import type {
  BasaltView,
  BasaltViewDescriptor,
  ResolvedViewDescriptor,
  ViewFactory,
  ViewMountContext,
  ViewPlacement,
  ViewSide,
  ViewStateUpdateMeta,
} from "./views";

export interface SettingsService {
  get<T = unknown>(key: string): T | undefined;
  has(key: string): boolean;
  getAll(): Record<string, unknown>;
  onChanged(listener: (payload: SettingsChangedPayload) => void): () => void;
  applyAll(values: Record<string, unknown>): void;
  set(key: string, value: unknown): Promise<void>;
}

export type VaultTreeSortOrder =
  | "name-asc"
  | "name-desc"
  | "mtime-desc"
  | "mtime-asc"
  | "ctime-desc"
  | "ctime-asc";

export type VaultIndexingProgress = IndexingProgressPayload;

export interface VaultIndexingSnapshot {
  isIndexing: boolean;
  progress: IndexingProgressPayload | null;
  settleEpoch: number;
}

export interface VaultSessionInfo {
  vaultPath?: string | null;
  vaultName?: string | null;
  bootReady?: boolean;
}

export interface VaultService {
  readonly vaultPath: string | null;
  readonly vaultName: string | null;
  readonly bootReady: boolean;
  readonly isIndexing: boolean;
  readonly indexingProgress: IndexingProgressPayload | null;
  readonly indexingSnapshot: VaultIndexingSnapshot;
  readonly sessionInfo: Required<VaultSessionInfo>;
  setSessionInfo(info: VaultSessionInfo): void;
  getRevision(): Promise<VaultRevisionPayload>;
  getTreeBytes(sortOrder?: VaultTreeSortOrder): Promise<Uint8Array>;
  subscribeIndexing(listener: () => void): () => void;
  dispose(): void;
}

export interface ViewRegistryService {
  register(input: BasaltViewDescriptor): IDisposable;
  unregister(type: string): void;
  get(type: string): ResolvedViewDescriptor | undefined;
  has(type: string): boolean;
  getAll(): ResolvedViewDescriptor[];
  getBySide(side: ViewSide): ResolvedViewDescriptor[];
  getByPlacement(placement: ViewPlacement): ResolvedViewDescriptor[];
  unregisterPluginViews(pluginId: string): void;
  pluginLeafExtensions(): string[];
  resolve(
    path: string,
    facts: EntryFacts,
    associations?: AssociationMap,
  ): Route;
  isNavigation(type: string): boolean;
  getIcon(type: string): string | undefined;
  /** Canonical glyph name for a vault entry, honoring leafKind and extension. */
  getIconForPath(path: string, leafKind?: string | null): string;
  getTitle(type: string): string | undefined;
  viewTypeForPath(path: string): string | null;
  readonly onDidChange: Event<void>;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export interface RecentsService {
  readonly paths: readonly string[];
  subscribe(listener: () => void): () => void;
  setRecents(paths: readonly string[]): void;
  normalizePathsForVault(vaultPath: string): void;
  pushRecent(path: string): void;
  removeRecent(path: string): void;
  clearRecents(): void;
}

export interface PluginHostService {
  readonly registry: unknown;
  readonly plugins: readonly unknown[];
  readonly ribbonItems: readonly unknown[];
  readonly statusBarItems: Record<string, unknown>;
  readonly editorExtensions: readonly unknown[];
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly errorCode: TransportErrorCode | null;
  readonly revision: number;
  subscribe(listener: () => void): () => void;
  reset(): void;
  setPlugins(plugins: unknown[]): void;
  addRibbonItem(item: unknown): void;
  removeRibbonItem(pluginId: string, commandId: string): void;
  setStatusBarItem(item: unknown): void;
  removeStatusBarItem(pluginId: string): void;
  addEditorExtension(registration: unknown): void;
  removeEditorExtensions(pluginId: string): void;
  cleanupInactivePlugins(activePluginIds: Set<string>): void;
  loadPlugins(): Promise<unknown[]>;
  list(): Promise<unknown[]>;
  listPlugins(): Promise<unknown[]>;
  setEnabled(id: string, enabled: boolean): Promise<unknown[]>;
  runCommand(commandId: string): Promise<void>;
  dispatchEvent(event: string, payload: string): Promise<void>;
  promptResult(promptId: number, value: string | null): Promise<void>;
  dispose(): void;
}

export interface EditorControllerLike {
  getView?: () => unknown | null;
}

export interface EditorControllersLike {
  reloadPath(path: string): void;
  forEach(fn: (controller: EditorControllerLike) => void): void;
}

export interface VaultResetRegistry {
  register(handler: () => void | Promise<void>): IDisposable;
  run(): Promise<void>;
  clear(): void;
}

export type {
  BasaltView,
  BasaltViewDescriptor,
  ViewFactory,
  ViewMountContext,
  ViewStateUpdateMeta,
};

export interface AppHub {
  readonly events: EventBus;
  readonly recents: RecentsService;
  readonly directTransport: DirectTransport;
  readonly endpoints: EndpointTables;
  readonly vault: VaultService;
  readonly views: ViewRegistryService;
  readonly documentAuthority: DocumentAuthority;
  readonly viewStates: ViewStateRegistry;
  readonly settings: SettingsService;
  readonly plugins: PluginHostService;
  readonly workspace?: unknown;
  readonly keymap?: unknown;
  readonly editorControllers?: EditorControllersLike;
  readonly updates?: HostUpdateController;
  requestFocusCheck(): void;
  resetIngressEpoch(reason?: string): void;
  dispose(): void;
}

export interface VaultRuntime extends AppHub {
  readonly resets: VaultResetRegistry;
  readonly disposables: DisposableStore;
}

export interface HostUpdateController {
  readonly state: ReadonlySignal<AppUpdateSnapshot>;
  getState(): AppUpdateSnapshot;
  checkNow(): Promise<AppUpdateSnapshot>;
  download(): Promise<AppUpdateSnapshot>;
  installOrOpenRelease(): Promise<AppUpdateSnapshot>;
  setAutoCheckUpdates(enabled: boolean): Promise<void>;
}

export interface BasaltHost {
  readonly store: DisposableStore;
  readonly events: EventBus;
  readonly directTransport: DirectTransport;
  readonly endpoints: EndpointTables;
  readonly settings: SettingsService;
  readonly runtime: VaultRuntime | null;
  readonly app: VaultRuntime | null;
  readonly updates?: HostUpdateController;
  switchVault(path: string): Promise<VaultRuntime>;
  closeVault(): Promise<void>;
  flushVault(): Promise<string[]>;
  dispose(): void;
}

export interface DocumentLeaseService {
  acquire<T>(
    path: string,
    leafId: string,
    adapter: LeafAdapter<T>,
    seed: { doc: T; rev: DocumentRev },
    options?: AcquireOptions,
  ): DocumentLease;
}

export type FileChangeSubscription = (
  handler: (batch: FileChangeBatch) => void,
) => () => void;
