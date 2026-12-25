import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type {
  DocumentAuthority,
  FileChangeBatch,
  OpenNoteOptions,
  PastedImageData,
  ViewLinkTarget,
  ViewStateRegistry,
} from "@workspace/app-api";
import type { EndpointTables } from "@workspace/platform";
import { Button } from "@workspace/ui/components/ui/button";

/**
 * Injected capability context for the Drawing vendor island.
 * Avoids reading legacy global `ViewServices` singletons.
 */
export interface DrawingViewContextValue {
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
  readonly readPasteImage?: () => Promise<PastedImageData | null>;
  readonly onFileChanged?: (handler: (batch: FileChangeBatch) => void) => () => void;
  readonly showNotice?: (message: string, timeoutMs?: number) => void;
}

export interface DrawingOverlayPortalProps {
  readonly overlayHostEl?: HTMLElement | null;
  readonly leafId: string;
  readonly layer: "banner" | "action";
  readonly isVisible?: boolean;
  readonly children: ReactNode;
}

/**
 * Routes Drawing conflict and action banners into the host overlay layer
 * outside `.workspace-leaf` containment, suppressed while the owning leaf is
 * hidden.
 */
export function DrawingOverlayPortal({
  overlayHostEl,
  leafId,
  layer,
  isVisible = true,
  children,
}: DrawingOverlayPortalProps) {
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

export function DrawingConflictBanner({
  onKeepMine,
  onReload,
}: {
  onKeepMine: () => void;
  onReload: () => void;
}) {
  return (
    <div
      role="alert"
      data-drawing-conflict-banner=""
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

export function DrawingActionBanner({
  message,
  tone = "error",
  onDismiss,
}: {
  message: string;
  tone?: "info" | "error";
  onDismiss: () => void;
}) {
  const toneClasses =
    tone === "error"
      ? "border-[var(--sat-state-danger)] bg-[color-mix(in_oklch,var(--sat-state-danger) 14%,var(--sat-surface-2))]"
      : "border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]";
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      data-drawing-action-banner={tone}
      className={`flex items-center gap-3 border-b px-3 py-2 sat-type-compact text-[var(--sat-text-primary)] shrink-0 ${toneClasses}`}
    >
      <span className="flex-1 leading-snug">{message}</span>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={onDismiss}
        className="border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]"
      >
        Dismiss
      </Button>
    </div>
  );
}
