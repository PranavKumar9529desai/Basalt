// CanvasToolbar — floating bottom bar for canvas element creation.
// Matches Obsidian Canvas: focused purely on creating cards, notes, media, and groups.

import {
  resolveVendorIcon,
  VendorButton as Button,
  VendorTooltip as Tooltip,
  VendorTooltipTrigger as TooltipTrigger,
  VendorTooltipContent as TooltipContent,
} from "../lib/vendorUi";

export interface CanvasToolbarProps {
  onAddTextCard: () => void;
  onAddNote: () => void;
  onAddMedia: () => void;
  onAddLink: () => void;
  onAddGroup: () => void;
  onZoomToFit?: () => void;
}

function ToolButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: React.ComponentType<{ size?: number; stroke?: number }>;
  label: string;
  onClick?: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={label}
            onClick={() => onClick?.()}
            className="text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] hover:scale-105 active:scale-95"
          >
            <Icon size={17} stroke={1.5} />
          </Button>
        }
      />
      <TooltipContent side="bottom">
        <span>{label}</span>
      </TooltipContent>
    </Tooltip>
  );
}

export function CanvasToolbar({
  onAddTextCard,
  onAddNote,
  onAddMedia,
  onAddLink,
  onAddGroup,
  onZoomToFit,
}: CanvasToolbarProps) {
  return (
    <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-0.5 rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]/90 px-1.5 py-1 shadow-lg backdrop-blur-md">
      <ToolButton
        icon={resolveVendorIcon("file-text")!}
        label="Add card (double-click canvas)"
        onClick={onAddTextCard}
      />
      <ToolButton
        icon={resolveVendorIcon("note")!}
        label="Add note from vault"
        onClick={onAddNote}
      />
      <ToolButton
        icon={resolveVendorIcon("photo")!}
        label="Add media / asset from vault"
        onClick={onAddMedia}
      />
      <ToolButton icon={resolveVendorIcon("link")!} label="Add web link" onClick={onAddLink} />
      <div className="mx-0.5 h-4 w-px bg-[var(--sat-layout-border)]" />
      <ToolButton
        icon={resolveVendorIcon("border-corner-rounded")!}
        label="Add group"
        onClick={onAddGroup}
      />
      {onZoomToFit && (
        <>
          <div className="mx-0.5 h-4 w-px bg-[var(--sat-layout-border)]" />
          <ToolButton
            icon={resolveVendorIcon("focus2")!}
            label="Zoom to fit"
            onClick={onZoomToFit}
          />
        </>
      )}
    </div>
  );
}
