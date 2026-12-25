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
 * islands (ADR-0151). Vendor-island banners, modals, pickers, context menus,
 * toolbar actions, and inline form controls render plain HTML through each
 * island's `vendorUi.tsx` with zero `@ui-sdk/core` registration, so they are
 * uncovered; host-owned shell chrome outside the islands stays agent-legible.
 * Upstream vendor internals also omit `@ui-sdk/core` descriptors.
 */
export const VENDOR_AGENT_COVERAGE_LIMITS: readonly VendorAgentCoverageLimit[] = [
  {
    viewType: "canvas",
    vendorPackage: "@xyflow/react",
    coveredSurfaces: [
      "None inside the Canvas vendor island — all island controls render plain HTML without @ui-sdk/core descriptors; host-owned shell chrome (tabs, ribbon, status bar, host overlays) remains agent-legible outside the island",
    ],
    uncoveredInternals: [
      "CanvasToolbar actions (plain HTML buttons in vendorUi.tsx, no agent descriptor)",
      "NotePickerModal / AssetPickerModal vendor picker controls (plain HTML in vendorUi.tsx, not FilePickerSurface)",
      "CanvasContextMenu items (plain HTML in vendorUi.tsx)",
      "Canvas conflict banner actions (plain HTML inside the island overlay)",
      "Canvas node and LinkNode inline form controls (plain HTML vendor controls)",
      "XYFlow pointer drag/pan/box-select gestures",
      "XYFlow edge handle drag-to-connect",
      "NodeResizer corner drag handles",
    ],
    reason:
      "The Canvas vendor island renders its own plain HTML controls through features/canvas/lib/vendorUi.tsx with zero @ui-sdk/core registration, and @xyflow/react adds no agent descriptors.",
  },
  {
    viewType: "drawing",
    vendorPackage: "@excalidraw/excalidraw",
    coveredSurfaces: [
      "None inside the Drawing vendor island — all island controls render plain HTML without @ui-sdk/core descriptors; host-owned shell chrome (tabs, ribbon, status bar, host overlays) remains agent-legible outside the island",
    ],
    uncoveredInternals: [
      "DrawingHeaderActions dropdown controls (mode toggle, export SVG/PNG, zoom to fit, load library URL) — plain HTML in vendorUi.tsx",
      "Drawing conflict and action banners — plain HTML inside the island overlay",
      "Raw Markdown textarea mode — plain HTML textarea",
      "Excalidraw internal toolbar, style inspector, and library drawer",
      "Excalidraw HTML canvas drawing surface and pointer gestures",
    ],
    reason:
      "@excalidraw/excalidraw and the island's own vendor HTML controls are not wrapped in @ui-sdk/core adapters.",
  },
] as const;
