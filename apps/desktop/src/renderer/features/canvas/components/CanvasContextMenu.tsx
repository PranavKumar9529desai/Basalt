// CanvasContextMenu — right-click menu for canvas nodes, edges, and background.
// Pure React UI; calls into controller callbacks. Anchored at click
// coordinates via the ContextMenuContent `anchor` trick the editor uses.

import { useMemo } from "react";
import {
  VendorContextMenu as MenuRoot,
  VendorContextMenuContent as ContextMenuContent,
  VendorContextMenuItem as ContextMenuItem,
  VendorContextMenuSeparator as ContextMenuSeparator,
  VendorIcon as Icon,
} from "../lib/vendorUi";

export type ContextTarget =
  | { kind: "background"; wx: number; wy: number }
  | { kind: "node"; id: string }
  | { kind: "edge"; id: string };

export interface CanvasContextMenuProps {
  target: ContextTarget | null;
  anchor: { x: number; y: number } | null;
  onClose: () => void;
  onAddTextCard: (wx: number, wy: number) => void;
  onAddNote: () => void;
  onDeleteSelection: () => void;
  onGroupSelection: () => void;
  onPaste?: () => void;
  onEditEdgeLabel?: (edgeId: string) => void;
}

export function CanvasContextMenu({
  target,
  anchor,
  onClose,
  onAddTextCard,
  onAddNote,
  onDeleteSelection,
  onGroupSelection,
  onPaste,
  onEditEdgeLabel,
}: CanvasContextMenuProps) {
  const menuAnchor = useMemo(() => {
    if (!anchor) return null;
    return {
      getBoundingClientRect: () => new DOMRect(anchor.x, anchor.y, 0, 0),
    };
  }, [anchor]);

  if (!target || !anchor) return null;

  return (
    <MenuRoot
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ContextMenuContent anchor={menuAnchor}>
        {target.kind === "background" && (
          <>
            <ContextMenuItem
              onClick={() => {
                onAddTextCard(target.wx, target.wy);
                onClose();
              }}
            >
              <Icon name="layout-grid" size={15} stroke={1.5} />
              Add text card
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() => {
                onAddNote();
                onClose();
              }}
            >
              <Icon name="note" size={15} stroke={1.5} />
              Add note from vault
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              onClick={() => {
                onPaste?.();
                onClose();
              }}
            >
              <Icon name="clipboard" size={15} stroke={1.5} />
              Paste
            </ContextMenuItem>
          </>
        )}

        {target.kind === "node" && (
          <>
            <ContextMenuItem
              onClick={() => {
                onGroupSelection();
                onClose();
              }}
            >
              <Icon name="border-corner-rounded" size={15} stroke={1.5} />
              Group
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              onClick={() => {
                onDeleteSelection();
                onClose();
              }}
            >
              <Icon name="trash" size={15} stroke={1.5} />
              Delete
            </ContextMenuItem>
          </>
        )}

        {target.kind === "edge" && (
          <>
            <ContextMenuItem
              onClick={() => {
                onEditEdgeLabel?.(target.id);
                onClose();
              }}
            >
              <Icon name="edit" size={15} stroke={1.5} />
              Add label
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              onClick={() => {
                onDeleteSelection();
                onClose();
              }}
            >
              <Icon name="trash" size={15} stroke={1.5} />
              Delete edge
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </MenuRoot>
  );
}
