import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type {
  DocumentAuthority,
  FileChangeBatch,
  OpenNoteOptions,
  ViewLinkTarget,
  ViewStateRegistry,
} from "@workspace/app-api";
import type { EndpointTables } from "@workspace/platform";
import type { PickerCandidate } from "@workspace/ui/components/file-picker";
import { Button } from "@workspace/ui/components/ui/button";

export type { PickerCandidate as CanvasPickerCandidate };

/**
 * Injected capability context for the Canvas vendor island.
 * Avoids reading legacy global `ViewServices` / `PickerServices` singletons.
 */
export interface CanvasViewContextValue {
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
}

export interface CanvasOverlayPortalProps {
  readonly overlayHostEl?: HTMLElement | null;
  readonly leafId: string;
  readonly layer: "banner" | "menu" | "modal";
  readonly isVisible?: boolean;
  readonly children: ReactNode;
}

/**
 * Routes Canvas modals, pickers, context menus, and conflict banners into the
 * host overlay layer outside `.workspace-leaf` containment, suppressed while
 * the owning leaf is hidden.
 */
export function CanvasOverlayPortal({
  overlayHostEl,
  leafId,
  layer,
  isVisible = true,
  children,
}: CanvasOverlayPortalProps) {
  if (!isVisible) return null;
  const wrapped = (
    <div
      data-vendor-overlay-layer={layer}
      data-vendor-leaf-id={leafId}
      className="pointer-events-auto"
    >
      {children}
    </div>
  );
  if (!overlayHostEl) return wrapped;
  return createPortal(wrapped, overlayHostEl, `${leafId}:${layer}`);
}

export function CanvasConflictBanner({
  onKeepMine,
  onReload,
}: {
  onKeepMine: () => void;
  onReload: () => void;
}) {
  return (
    <div
      role="alert"
      data-canvas-conflict-banner=""
      className="flex items-center gap-3 border-b border-[var(--sat-state-danger)] bg-[color-mix(in_oklch,var(--sat-state-danger) 18%,var(--sat-surface-2))] px-3 py-2 sat-type-body text-[var(--sat-text-primary)] shrink-0"
    >
      <span className="flex-1 sat-type-compact leading-snug">
        File changed externally. Keep your edits or reload from disk?
      </span>
      <Button
        type="button"
        size="xs"
        onClick={() => void onKeepMine()}
        className="border-transparent bg-[var(--sat-state-danger)] text-[var(--sat-text-inverse)] hover:opacity-90"
      >
        Keep mine
      </Button>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={() => void onReload()}
        className="border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
      >
        Reload from disk
      </Button>
    </div>
  );
}
