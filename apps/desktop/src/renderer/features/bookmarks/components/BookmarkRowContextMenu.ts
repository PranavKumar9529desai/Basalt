/**
 * Shared right-click context menu for the bookmark tree (ADR-0151).
 * Owns one pointer-anchored `mountVanillaMenu` per tree instead of one menu
 * portal per row.
 */
import {
  mountVanillaMenu,
  type VanillaMenu,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface SharedBookmarkContextMenu {
  openAt(
    event: MouseEvent,
    items: VanillaMenuEntry[],
    onAction: (value: string) => void,
  ): void;
  destroy(): void;
}

export function createSharedBookmarkContextMenu(): SharedBookmarkContextMenu {
  const anchorEl = document.createElement("div");
  anchorEl.setAttribute("aria-hidden", "true");
  anchorEl.tabIndex = -1;
  anchorEl.style.position = "fixed";
  anchorEl.style.width = "0px";
  anchorEl.style.height = "0px";
  anchorEl.style.pointerEvents = "none";
  anchorEl.style.left = "0px";
  anchorEl.style.top = "0px";
  document.body.appendChild(anchorEl);

  let activeAction: ((value: string) => void) | null = null;
  let menu: VanillaMenu | null = null;
  menu = mountVanillaMenu({
    open: false,
    modal: "pointer",
    triggerEl: anchorEl,
    side: "bottom",
    align: "start",
    sideOffset: 2,
    items: [],
    contentAttributes: {
      "data-slot": "context-menu-content",
      "aria-label": "Bookmark menu",
    },
    onOpenChange: (open) => {
      if (!open) menu?.setOpen(false);
    },
    onAction: (value) => {
      menu?.setOpen(false);
      activeAction?.(value);
    },
  });

  return {
    openAt(event, items, onAction) {
      event.preventDefault();
      event.stopPropagation();
      activeAction = onAction;
      anchorEl.style.left = `${event.clientX + 2}px`;
      anchorEl.style.top = `${event.clientY + 2}px`;
      menu?.update({ items, open: true });
    },
    destroy() {
      activeAction = null;
      menu?.destroy();
      menu = null;
      anchorEl.remove();
    },
  };
}
