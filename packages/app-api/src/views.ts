import type { Event } from "@workspace/utils/pure";
import type {
  ViewHistorySnapshot,
  ViewLeafHistory,
  ViewLeafVisibility,
} from "./domain";

export type ViewSide = "left" | "right";

export type ViewPlacement = "dock" | "pane" | "both";

export type ViewPriority = "builtin" | "default" | "option";

export interface ViewDescriptorMetadata {
  type: string;
  name?: string;
  title?: string;
  glyph?: string;
  placement?: ViewPlacement;
  side?: ViewSide;
  component?: unknown;
  preview?: unknown;
  navigation?: boolean;
  closable?: boolean;
  defaultOpen?: boolean;
  dockable?: ViewSide[];
  canPin?: boolean;
  keepAlive?: boolean;
  pluginId?: string;
  canRename?: boolean;
  canToggleMode?: boolean;
  extensions?: string[];
  dataMode?: "text" | "binary" | "none";
  priority?: ViewPriority;
}

export interface ResolvedViewDescriptor extends ViewDescriptorMetadata {
  title: string;
  name: string;
  navigation: boolean;
}

export interface WorkspaceLeafHandle
  extends ViewLeafHistory,
    Partial<ViewLeafVisibility> {
  readonly id: string;
  readonly viewType: string;
  readonly state: Record<string, unknown>;
  readonly contentEl: HTMLElement;
  readonly pinned: boolean;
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
