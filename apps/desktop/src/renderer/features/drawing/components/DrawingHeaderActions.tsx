import { memo, useEffect, useRef, useState } from "react";
import { VendorButton as Button, VendorIcon as Icon } from "../lib/vendorUi";
import type { DrawingViewMode } from "../types";

export interface DrawingHeaderActionsProps {
  viewMode: DrawingViewMode;
  onToggleViewMode: () => void;
  onExportSvg: () => void;
  onExportPng: () => void;
  onZoomToFit?: () => void;
  onLoadLibraryFromUrl?: () => void;
}

const ICON_BTN =
  "h-7 w-7 p-0 flex items-center justify-center rounded-[6px] text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)] active:bg-[var(--sat-wash-active)]";

/**
 * Drawing pane settings strip — floats at the top-right of the pane, above
 * the Excalidraw surface, as a compact vertical button. The dropdown panel
 * opens to the left of the strip so it never covers the canvas area directly
 * under the button.
 */
export const DrawingHeaderActions = memo(function DrawingHeaderActions({
  viewMode,
  onToggleViewMode,
  onExportSvg,
  onExportPng,
  onZoomToFit,
  onLoadLibraryFromUrl,
}: DrawingHeaderActionsProps) {
  const [panelOpen, setPanelOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!panelOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setPanelOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        const items = menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
        const list = items ? [...items] : [];
        if (list.length === 0) return;
        const index = list.indexOf(document.activeElement as HTMLElement);
        list[(index + 1) % list.length]?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [panelOpen]);

  const run = (action: () => void) => () => {
    setPanelOpen(false);
    triggerRef.current?.focus();
    action();
  };

  const itemClass =
    "flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left sat-type-compact text-[var(--sat-text-primary)] outline-hidden hover:bg-[var(--sat-wash-hover)] focus-visible:bg-[var(--sat-wash-active)]";

  return (
    <div className="pointer-events-auto absolute top-[72px] right-3 z-30">
      <div className="flex flex-col items-center gap-1 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)]">
        <Button
          ref={triggerRef}
          type="button"
          aria-label="Drawing settings"
          aria-expanded={panelOpen}
          className={ICON_BTN}
          onClick={() => setPanelOpen((open) => !open)}
        >
          {panelOpen ? (
            <Icon name="x" size={15} />
          ) : (
            <Icon name="settings" size={15} />
          )}
        </Button>
      </div>

      {panelOpen && (
        <div
          ref={menuRef}
          role="menu"
          tabIndex={-1}
          className="absolute top-full right-0 z-40 mt-2 min-w-[180px] rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)]"
        >
          <fieldset className="m-0 border-0 p-0">
            <legend className="px-2 py-1 sat-type-micro uppercase tracking-wide text-[var(--sat-text-muted)]">
              Drawing
            </legend>
            <Button type="button" role="menuitem" className={itemClass} onClick={run(onToggleViewMode)}>
              {viewMode === "canvas" ? (
                <>
                  <Icon name="code" size={13} />
                  <span>Raw Markdown</span>
                </>
              ) : (
                <>
                  <Icon name="palette" size={13} />
                  <span>Canvas</span>
                </>
              )}
            </Button>
            {viewMode === "canvas" && onZoomToFit && (
              <Button type="button" role="menuitem" className={itemClass} onClick={run(onZoomToFit)}>
                <Icon name="maximize" size={13} />
                <span>Zoom to fit</span>
              </Button>
            )}
          </fieldset>

          {viewMode === "canvas" && (
            <>
              <hr className="my-1 border-[var(--sat-layout-border)]" />
              <fieldset className="m-0 border-0 p-0">
                <legend className="px-2 py-1 sat-type-micro uppercase tracking-wide text-[var(--sat-text-muted)]">
                  Export
                </legend>
                <Button type="button" role="menuitem" className={itemClass} onClick={run(onExportSvg)}>
                  <Icon name="download" size={13} />
                  <span>SVG</span>
                </Button>
                <Button type="button" role="menuitem" className={itemClass} onClick={run(onExportPng)}>
                  <Icon name="photo" size={13} />
                  <span>PNG</span>
                </Button>
              </fieldset>

              <hr className="my-1 border-[var(--sat-layout-border)]" />
              <fieldset className="m-0 border-0 p-0">
                <legend className="px-2 py-1 sat-type-micro uppercase tracking-wide text-[var(--sat-text-muted)]">
                  Library
                </legend>
                {onLoadLibraryFromUrl && (
                  <Button type="button" role="menuitem" className={itemClass} onClick={run(onLoadLibraryFromUrl)}>
                    <Icon name="link" size={13} />
                    <span>Load from URL</span>
                  </Button>
                )}
              </fieldset>
            </>
          )}
        </div>
      )}
    </div>
  );
});
