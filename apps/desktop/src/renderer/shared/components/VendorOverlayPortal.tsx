import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import type { VendorOverlayLayer } from "./VendorViewProps";

export interface VendorOverlayPortalProps {
  readonly overlayHostEl: HTMLElement | null | undefined;
  readonly leafId: string;
  readonly layer: VendorOverlayLayer;
  readonly isVisible?: boolean;
  readonly children: ReactNode;
}

/**
 * Renders vendor leaf modals, pickers, context menus, and banners in the host
 * overlay layer outside `.workspace-leaf` containment. Returns `null` while
 * the owning leaf is hidden so inactive tabs cannot bleed UI over active tabs.
 */
export function VendorOverlayPortal({
  overlayHostEl,
  leafId,
  layer,
  isVisible = true,
  children,
}: VendorOverlayPortalProps) {
  if (!isVisible) return null;
  const content = (
    <div
      data-vendor-overlay-layer={layer}
      data-vendor-leaf-id={leafId}
      className="pointer-events-auto"
    >
      {children}
    </div>
  );
  if (!overlayHostEl) return content;
  return createPortal(content, overlayHostEl, `${leafId}:${layer}`);
}

export interface VendorConflictBannerProps {
  readonly onKeepMine: () => void;
  readonly onReload: () => void;
}

/**
 * Host-overlay conflict banner shared by quarantined vendor islands.
 */
export function VendorConflictBanner({
  onKeepMine,
  onReload,
}: VendorConflictBannerProps) {
  return (
    <div
      role="alert"
      data-vendor-conflict-banner=""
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

export interface VendorActionBannerProps {
  readonly message: string;
  readonly tone?: "info" | "error";
  readonly onDismiss: () => void;
}

/**
 * Host-overlay action/status banner for non-blocking vendor island feedback.
 */
export function VendorActionBanner({
  message,
  tone = "error",
  onDismiss,
}: VendorActionBannerProps) {
  const toneClasses =
    tone === "error"
      ? "border-[var(--sat-state-danger)] bg-[color-mix(in_oklch,var(--sat-state-danger) 14%,var(--sat-surface-2))]"
      : "border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]";
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      data-vendor-action-banner={tone}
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
