import type { ComponentType } from "react";
import type { EditorView } from "@codemirror/view";
import type { VaultChangeBatch } from "@workspace/platform";
import type { PreviewRenderProps } from "@workspace/views";

/** A change batch plus the path set derived from its changes. */
export interface VaultChangeBatchView extends VaultChangeBatch {
  paths: Set<string>;
}

/** Wire payload of the `vault::stage` core event. */
export interface BootStagePayload {
  generation: number;
  stage: string;
}

/** Wire payload of the `vault://indexing-progress` core event. */
export interface IndexingProgressPayload {
  total: number;
  indexed: number;
  percentage: number;
  phase: string;
}

/** Wire payload of the `vault://indexing-complete` core event. */
export interface IndexingCompletePayload {
  total: number;
  duration_ms: number;
}

/** Wire payload of the `theme:bundle-updated` core event. */
export interface ThemeBundlePayload {
  compiledCss: string;
  enabledSnippets: string[];
  customTheme: string | null;
  mtimes: Record<string, number>;
}

/** Current vault generation + revision, as reported by `get_vault_revision`. */
export interface VaultRevisionPayload {
  generation: number;
  revision: number;
}

/** Emitted when the ingress adopts a new generation epoch. */
export interface VaultResetPayload {
  ingressEpoch: number;
  generation: number | null;
  reason: string;
}

/** Emitted when a focus pull finds the vault revision advanced past a gap. */
export interface VaultRevalidatedPayload {
  generation: number;
  revision: number;
  previousRevision: number;
}

/** Why the ingress fenced a transport event instead of forwarding it. */
export type VaultEventDroppedReason =
  | "stale-generation"
  | "stale-revision"
  | "generation-mismatch"
  | "stale-ingress-epoch";

/**
 * Emitted when ingress drops a transport event at its generation/revision
 * fence, so a loss is observable instead of silent — terminal events such
 * as `vault://indexing-complete` included. `droppedEvents` is the
 * cumulative count including this drop, across epochs.
 */
export interface VaultEventDroppedPayload {
  /** Transport topic that was dropped, e.g. `vault://indexing-complete`. */
  topic: string;
  reason: VaultEventDroppedReason;
  /** True for terminal events whose loss would stall transient state. */
  terminal: boolean;
  droppedEvents: number;
  ingressEpoch: number;
  generation: number | null;
}

/** Emitted after a setting persists through `App.settings`. */
export interface SettingsChangedPayload {
  key: string;
  value: unknown;
}

export type WorkspaceLayoutChangeKind =
  | "split"
  | "resize"
  | "dock"
  | "stacked"
  | "hydrate";

export interface WorkspaceActiveLeafPayload {
  previousLeafId: string | null;
  activeLeafId: string | null;
}

export interface WorkspaceTabsChangedPayload {
  paneId: string;
  kind: "insert" | "remove" | "reorder";
}

/** Typed payload map for `app.events`. */
export interface AppEventMap {
  "workspace:active-leaf-changed": WorkspaceActiveLeafPayload;
  "workspace:active-note-changed": WorkspaceActiveLeafPayload;
  "workspace:leaves-changed": { kind: "mounted" };
  "workspace:tabs-changed": WorkspaceTabsChangedPayload;
  "workspace:layout-changed": { kind: WorkspaceLayoutChangeKind };
  "vault:changed": VaultChangeBatchView;
  "vault:external-changed": VaultChangeBatchView;
  "vault:structure-changed": VaultChangeBatchView;
  "vault:links-changed": VaultChangeBatchView;
  "vault:assets-changed": VaultChangeBatchView;
  "vault:event-dropped": VaultEventDroppedPayload;
  "vault:reset": VaultResetPayload;
  "vault:stage": BootStagePayload;
  "vault:indexing-progress": IndexingProgressPayload;
  "vault:indexing-complete": IndexingCompletePayload;
  "vault:revalidated": VaultRevalidatedPayload;
  "theme:bundle-updated": ThemeBundlePayload;
  "settings:changed": SettingsChangedPayload;
  "plugins:changed": { revision: number };
  "bookmarks:changed": void;
  "app:focus": void;
}

export type AppEventTopic = keyof AppEventMap;

export type AppEventHandler<T extends AppEventTopic> = (
  payload: AppEventMap[T],
) => void;

/** One resolved link target, as answered by the core `suggest` endpoint. */
export interface LinkTargetResult {
  type: "note" | "folder" | "asset";
  path: string;
  name: string;
}

/** Minimal structural target for focus / visibility wiring (window, document, or a test fake). */
export interface FocusTargetLike {
  addEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: unknown,
  ): void;
  removeEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: unknown,
  ): void;
  visibilityState?: string;
}

/** Headings and block anchors of one note, collected from its text. */
export interface NoteOutline {
  headings: string[];
  blocks: string[];
}

/**
 * Unified view registration accepted by `app.views.register` — the canonical
 * `@workspace/views` descriptor shape (glyph string, optional preview
 * component, extension/data-mode contract, chrome/placement flags), with
 * app-side `title` alias resolved at registration.
 * `navigation` decides whether focusing the leaf takes the active note
 * target; it defaults from the view type when omitted.
 */
export interface ViewDescriptorInput {
  type: string;
  title?: string;
  name?: string;
  /**
   * Canonical glyph name for the view type (a `GlyphName` from
   * `@workspace/ui/components/icons`), read by tab chrome and view menus.
   */
  glyph?: string;
  component?: unknown;
  /** Optional rich preview component, rendered by `DocumentPreview`. */
  preview?: ComponentType<PreviewRenderProps>;
  navigation?: boolean;
  placement?: "dock" | "pane" | "both";
  side?: "left" | "right";
  extensions?: string[];
  dataMode?: "text" | "binary" | "none";
  priority?: "builtin" | "default" | "option";
  closable?: boolean;
  defaultOpen?: boolean;
  dockable?: Array<"left" | "right">;
  canPin?: boolean;
  keepAlive?: boolean;
  pluginId?: string;
  canRename?: boolean;
  canToggleMode?: boolean;
}

/** A registered view with defaults resolved (`title` and `navigation` present). */
export interface ViewDescriptor extends ViewDescriptorInput {
  title: string;
  name: string;
  navigation: boolean;
}

/** One editor controller, structurally: the slice viewServices reads. */
export interface EditorControllerLike {
  getView?: () => EditorView | null;
}

/**
 * Tiny structural slice of the editor controller registry consumed through
 * the hub (`app.editorControllers`, attached by the wiring layer). The real
 * `EditorControllerRegistry` satisfies it without casts at call sites.
 */
export interface EditorControllersLike {
  reloadPath(path: string): void;
  flushPathIfDirty(path: string): Promise<void>;
  forEach(fn: (controller: EditorControllerLike) => void): void;
}
