import type {
  AppHub,
  DocumentAuthority,
  FileChangeBatch,
  OpenNoteOptions,
  PastedImageData,
  ViewLinkTarget,
  ViewStateRegistry,
  ViewTabInfo,
  WorkspaceLeafHandle,
} from "@workspace/app-api";
import type { EndpointTables } from "@workspace/platform";
import type { PickerCandidate } from "@workspace/ui/components/file-picker";

export type VendorOverlayLayer = "banner" | "menu" | "modal" | "action";

export type VendorViewType = "canvas" | "drawing";

export type { PickerCandidate as VendorPickerCandidate };

/**
 * Injected capability context passed to quarantined React vendor islands
 * (`features/canvas`, `features/drawing`) instead of legacy global
 * `ViewServices` / `PickerServices`.
 */
export interface VendorViewContext {
  readonly endpoints?: EndpointTables;
  readonly documentAuthority?: DocumentAuthority;
  readonly viewStates?: ViewStateRegistry;
  readonly openNote?: (
    path: string,
    options?: OpenNoteOptions,
  ) => Promise<string | null>;
  readonly findLinkTarget?: (
    name: string,
    sourcePath?: string,
  ) => ViewLinkTarget | undefined;
  readonly revealFolder?: (relPath: string) => void;
  readonly resolveAsset?: (target: string, sourcePath?: string) => string | null;
  readonly getDrawingSvg?: (
    path: string,
    sourcePath?: string,
  ) => Promise<string | null>;
  readonly readPreviewText?: (path: string) => Promise<string>;
  readonly isMermaidTrusted?: () => boolean;
  readonly trustMermaidVault?: () => void;
  readonly onFileChanged?: (handler: (batch: FileChangeBatch) => void) => () => void;
  readonly showNotice?: (message: string, timeoutMs?: number) => void;
  readonly searchNotes?: (query: string) => Promise<PickerCandidate[]>;
  readonly listAssets?: (
    query: string,
    kind?: string,
  ) => Promise<PickerCandidate[]>;
  readonly readPasteImage?: () => Promise<PastedImageData | null>;
}

/**
 * Props injected by the host-owned vendor escape root into quarantined
 * Excalidraw/XYFlow leaf islands mounted behind native `BasaltView` adapters.
 */
export interface VendorViewProps {
  readonly tab: ViewTabInfo;
  readonly leafId: string;
  readonly leaf?: WorkspaceLeafHandle;
  readonly app?: AppHub;
  readonly viewContext?: VendorViewContext;
  /** Host overlay layer element positioned outside `.workspace-leaf` containment. */
  readonly overlayHostEl?: HTMLElement | null;
  /** Tracks whether this leaf is currently visible in its pane. */
  readonly isVisible?: boolean;
  /** Notifies the host `OverlayHost` when a leaf-scoped overlay opens or closes. */
  readonly onOverlayStateChange?: (
    overlayId: string,
    open: boolean,
    onEscape?: () => void,
  ) => void;
}

export interface VendorAgentCoverageLimit {
  readonly viewType: VendorViewType;
  readonly vendorPackage: string;
  readonly coveredSurfaces: readonly string[];
  readonly uncoveredInternals: readonly string[];
  readonly reason: string;
}

/**
 * Documented agent-surface coverage limits for quarantined React-only vendor
 * islands (ADR-0151). Host-owned banners, modals, pickers, context menus, and
 * toolbar actions stay agent-legible; upstream canvas drawing internals omit
 * `@ui-sdk/core` agent descriptors.
 */
export const VENDOR_AGENT_COVERAGE_LIMITS: readonly VendorAgentCoverageLimit[] = [
  {
    viewType: "canvas",
    vendorPackage: "@xyflow/react",
    coveredSurfaces: [
      "CanvasToolbar actions",
      "NotePickerModal / AssetPickerModal (FilePickerSurface)",
      "CanvasContextMenu items",
      "Host-overlay DocumentConflictBanner actions",
    ],
    uncoveredInternals: [
      "XYFlow pointer drag/pan/box-select gestures",
      "XYFlow edge handle drag-to-connect",
      "NodeResizer corner drag handles",
    ],
    reason:
      "@xyflow/react renders an imperative React canvas graph without @ui-sdk/core agent descriptors.",
  },
  {
    viewType: "drawing",
    vendorPackage: "@excalidraw/excalidraw",
    coveredSurfaces: [
      "DrawingHeaderActions dropdown (mode toggle, export SVG/PNG, zoom to fit, load library URL)",
      "Host-overlay conflict and action banners",
      "Raw Markdown textarea mode",
    ],
    uncoveredInternals: [
      "Excalidraw internal toolbar, style inspector, and library drawer",
      "Excalidraw HTML canvas drawing surface and pointer gestures",
    ],
    reason:
      "@excalidraw/excalidraw is a React-only upstream package whose internal UI is not wrapped in Basalt UI SDK adapters.",
  },
] as const;
