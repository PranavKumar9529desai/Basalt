/**
 * Native right-click menu attachment for bookmark rows, backed by one
 * pointer-anchored `mountVanillaMenu` per row (ADR-0151).
 */
import {
  mountVanillaMenu,
  type VanillaMenu,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";

export function attachBookmarkContextMenu(
  triggerEl: HTMLElement,
  itemsFactory: () => VanillaMenuEntry[],
  onAction: (value: string) => void,
): () => void {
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

  let menu: VanillaMenu | null = null;
  menu = mountVanillaMenu({
    open: false,
    modal: "pointer",
    triggerEl: anchorEl,
    side: "bottom",
    align: "start",
    sideOffset: 2,
    items: itemsFactory(),
    contentAttributes: {
      "data-slot": "context-menu-content",
      "aria-label": "Bookmark menu",
    },
    onOpenChange: (open) => {
      if (!open) menu?.setOpen(false);
    },
    onAction: (value) => {
      menu?.setOpen(false);
      onAction(value);
    },
  });

  const listener = (raw: Event): void => {
    const event = raw as MouseEvent;
    event.preventDefault();
    event.stopPropagation();
    anchorEl.style.left = `${event.clientX + 2}px`;
    anchorEl.style.top = `${event.clientY + 2}px`;
    menu?.update({ items: itemsFactory(), open: true });
  };
  triggerEl.addEventListener("contextmenu", listener);

  return () => {
    triggerEl.removeEventListener("contextmenu", listener);
    menu?.destroy();
    menu = null;
    anchorEl.remove();
  };
}
