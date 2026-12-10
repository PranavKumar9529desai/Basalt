import { Icon } from "@workspace/ui/components/icons";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import { memo, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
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
  "h-7 w-7 p-0 flex items-center justify-center rounded-md text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]";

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

  return (
    <DropdownMenu open={panelOpen} onOpenChange={setPanelOpen}>
      <div className="absolute top-[72px] right-3 z-30 flex flex-col items-center gap-1 rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/90 backdrop-blur-md p-1 shadow-sm">
        <ToolbarIconButton
          label="Drawing settings"
          icon={
            panelOpen ? (
              <Icon name="x" size={15} />
            ) : (
              <Icon name="settings" size={15} />
            )
          }
          className={ICON_BTN}
          composeTrigger={(trigger) => (
            <DropdownMenuTrigger render={trigger} />
          )}
        />
      </div>

      <DropdownMenuContent
        side="left"
        align="start"
        sideOffset={0}
        className="min-w-[160px] p-2"
      >
        {/* UI SDK menu labels sit inside a group. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel className="sat-type-micro uppercase tracking-wide">
            Drawing
          </DropdownMenuLabel>
          <DropdownMenuItem onClick={onToggleViewMode}>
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
          </DropdownMenuItem>

          {viewMode === "canvas" && onZoomToFit && (
            <DropdownMenuItem onClick={onZoomToFit}>
              <Icon name="maximize" size={13} />
              <span>Zoom to fit</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>

        {viewMode === "canvas" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="sat-type-micro uppercase tracking-wide">
                Export
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={onExportSvg}>
                <Icon name="download" size={13} />
                <span>SVG</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onExportPng}>
                <Icon name="photo" size={13} />
                <span>PNG</span>
              </DropdownMenuItem>
            </DropdownMenuGroup>

            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="sat-type-micro uppercase tracking-wide">
                Library
              </DropdownMenuLabel>
              {onLoadLibraryFromUrl && (
                <DropdownMenuItem onClick={onLoadLibraryFromUrl}>
                  <Icon name="link" size={13} />
                  <span>Load from URL</span>
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
