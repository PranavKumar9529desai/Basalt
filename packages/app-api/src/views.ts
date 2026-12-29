import type { DisposableStore, Event, IDisposable } from "@workspace/utils/pure";
import type {
  ViewHistorySnapshot,
  ViewLeafHistory,
  ViewLeafVisibility,
} from "./domain";
import type { AppHub } from "./host";
import type { ViewStateProvider } from "./viewStateRegistry";

export type ViewSide = "left" | "right";

export type ViewPlacement = "dock" | "pane" | "both";

export type ViewPriority = "builtin" | "default" | "option";

/** How the leaf renders its `.view-header` bar. */
export type ViewHeaderMode = "standard" | "overlay" | "hidden";

/** Surface role shared by the leaf body and its active tab chrome. */
export type ViewLeafSurface = "editor" | "canvas";

export interface ViewStateUpdateMeta {
  readonly isNavigation: boolean;
  readonly navigationVersion?: number;
  readonly stateVersion?: number;
}

export interface ViewMountContext {
  readonly app: AppHub;
  readonly leaf: WorkspaceLeafHandle;
  readonly disposables: DisposableStore;
  registerViewStateProvider?: (provider: ViewStateProvider) => IDisposable;
}

export interface BasaltView {
  readonly type: string;
  mount(containerEl: HTMLElement, ctx: ViewMountContext): void;
  updateState?(state: unknown, meta?: ViewStateUpdateMeta): void;
  onShow?(): void;
  onHide?(): void;
  getViewState?(): unknown;
  dispose(): void;
}

export type ViewFactory = (ctx: ViewMountContext) => BasaltView;

export interface ViewDescriptorMetadata {
  type: string;
  name?: string;
  title?: string;
  glyph?: string;
  placement?: ViewPlacement;
  side?: ViewSide;
  headerMode?: ViewHeaderMode;
  leafSurface?: ViewLeafSurface;
  /** Primary native lifecycle factory for this view type. */
  createView?: ViewFactory;
  preview?: unknown;
  navigation?: boolean;
  closable?: boolean;
  defaultOpen?: boolean;
  dockable?: ViewSide[];
  canPin?: boolean;
  keepAlive?: boolean;
  /**
   * Optional idle TTL (ms) after which `ViewHost` may harvest view state and
   * dispose this view while hidden, provided no document lease is dirty.
   */
  idleShedMs?: number;
  pluginId?: string;
  canRename?: boolean;
  canToggleMode?: boolean;
  extensions?: string[];
  dataMode?: "text" | "binary" | "none";
  priority?: ViewPriority;
}

export interface BasaltViewDescriptor extends ViewDescriptorMetadata {
  createView?: ViewFactory;
}

export interface ResolvedViewDescriptor extends ViewDescriptorMetadata {
  title: string;
  name: string;
  navigation: boolean;
}

export function isNativeViewDescriptor(
  descriptor: ViewDescriptorMetadata | undefined | null,
): descriptor is ViewDescriptorMetadata & { createView: ViewFactory } {
  return typeof descriptor?.createView === "function";
}

export interface WorkspaceLeafHandle
  extends ViewLeafHistory,
    Partial<ViewLeafVisibility> {
  readonly id: string;
  readonly viewType: string;
  readonly state: Record<string, unknown>;
  readonly contentEl: HTMLElement;
  readonly pinned: boolean;
  readonly stateVersion?: number;
  readonly navigationVersion?: number;
  readonly onDidChangeState?: Event<void>;
  getViewState(): unknown;
  setViewState(
    next: { type?: string; state?: Record<string, unknown> },
    options?: unknown,
  ): void;
  setTitle(title: string): void;
  focus(): void;
  dispose(): void;
}

export type ViewLeafHistorySnapshot = ViewHistorySnapshot;
