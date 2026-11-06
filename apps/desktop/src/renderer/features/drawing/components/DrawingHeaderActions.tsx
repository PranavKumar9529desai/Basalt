import { memo, useRef, useState } from "react";
import {
  IconCode,
  IconDownload,
  IconLink,
  IconMaximize,
  IconPalette,
  IconPhoto,
  IconSettings,
  IconX,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
} from "@workspace/ui/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/ui/tooltip";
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
  // Base UI's Positioner anchors the popup to an element. Without a
  // DropdownMenuTrigger (this button is a plain Button so the Tooltip can wrap
  // it), the anchor must be passed explicitly or the popup opens unpositioned.
  const settingsButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <DropdownMenu open={panelOpen} onOpenChange={setPanelOpen}>
      <div
        className="absolute top-[72px] right-3 z-30 flex flex-col items-center gap-1 rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]/90 backdrop-blur-md p-1 shadow-sm"
        aria-label="Drawing actions"
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                ref={settingsButtonRef}
                variant="ghost"
                size="icon"
                className={ICON_BTN}
                onClick={() => setPanelOpen((v) => !v)}
                aria-label="Drawing settings"
                aria-expanded={panelOpen}
              >
                {panelOpen ? <IconX size={15} /> : <IconSettings size={15} />}
              </Button>
            }
          />
          <TooltipContent>Drawing settings</TooltipContent>
        </Tooltip>
      </div>

      <DropdownMenuPortal>
        <DropdownMenuContent
          anchor={settingsButtonRef.current ?? undefined}
          side="left"
          align="start"
          sideOffset={0}
          className="min-w-[160px] p-2"
        >
          {/* Base UI Menu.GroupLabel throws MenuGroupRootContext outside a
              Menu.Group - every label must sit in its own group. */}
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-[var(--sat-type-xs)] uppercase tracking-wide">
              Drawing
            </DropdownMenuLabel>
            <DropdownMenuItem onClick={onToggleViewMode}>
              {viewMode === "canvas" ? (
                <>
                  <IconCode size={13} />
                  <span>Raw Markdown</span>
                </>
              ) : (
                <>
                  <IconPalette size={13} />
                  <span>Canvas</span>
                </>
              )}
            </DropdownMenuItem>

            {viewMode === "canvas" && onZoomToFit && (
              <DropdownMenuItem onClick={onZoomToFit}>
                <IconMaximize size={13} />
                <span>Zoom to fit</span>
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>

          {viewMode === "canvas" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-[var(--sat-type-xs)] uppercase tracking-wide">
                  Export
                </DropdownMenuLabel>
                <DropdownMenuItem onClick={onExportSvg}>
                  <IconDownload size={13} />
                  <span>SVG</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onExportPng}>
                  <IconPhoto size={13} />
                  <span>PNG</span>
                </DropdownMenuItem>
              </DropdownMenuGroup>

              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-[var(--sat-type-xs)] uppercase tracking-wide">
                  Library
                </DropdownMenuLabel>
                {onLoadLibraryFromUrl && (
                  <DropdownMenuItem onClick={onLoadLibraryFromUrl}>
                    <IconLink size={13} />
                    <span>Load from URL</span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
});
