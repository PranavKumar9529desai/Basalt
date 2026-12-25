/**
 * Native imperative right-click node menu backed by `mountVanillaMenu`
 * (`@ui-sdk/core/menu`). Preserves tag, folder, and note actions, Escape and
 * outside-press dismissal, and reopen on a fresh target object.
 */
import {
  mountVanillaMenu,
  type VanillaMenu,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface GraphMenuTarget {
  readonly x: number;
  readonly y: number;
  readonly full: number;
  readonly isTag?: boolean;
  readonly isFolder?: boolean;
}

export interface GraphContextMenuCallbacks {
  readonly onOpen: (full: number) => void;
  readonly onOpenInNewTab: (full: number) => void;
  readonly onCenter: (full: number) => void;
  readonly onOpenLocalGraph: (full: number) => void;
  readonly onFilter: (full: number) => void;
  readonly onExpand: (full: number) => void;
}

export interface NativeGraphContextMenu {
  update(target: GraphMenuTarget | null): void;
  destroy(): void;
}

function buildItems(
  target: GraphMenuTarget,
  callbacks: GraphContextMenuCallbacks,
): VanillaMenuEntry[] {
  if (target.isTag) {
    return [
      {
        value: "filter",
        label: "Filter by tag",
        onSelect: () => callbacks.onFilter(target.full),
      },
      {
        value: "center",
        label: "Center in Graph",
        onSelect: () => callbacks.onCenter(target.full),
      },
    ];
  }
  const items: VanillaMenuEntry[] = [
    {
      value: "open",
      label: target.isFolder ? "Reveal in Files" : "Open",
      onSelect: () => callbacks.onOpen(target.full),
    },
  ];
  if (!target.isFolder) {
    items.push({
      value: "open-tab",
      label: "Open in New Tab",
      onSelect: () => callbacks.onOpenInNewTab(target.full),
    });
  }
  items.push(
    {
      value: "center",
      label: "Center in Graph",
      onSelect: () => callbacks.onCenter(target.full),
    },
    {
      value: "local",
      label: "Open Local Graph",
      onSelect: () => callbacks.onOpenLocalGraph(target.full),
    },
    {
      value: "expand",
      label: "Expand neighborhood",
      onSelect: () => callbacks.onExpand(target.full),
    },
  );
  return items;
}

export function mountGraphNodeMenu(
  hostContainer: HTMLElement,
  callbacks: GraphContextMenuCallbacks,
): NativeGraphContextMenu {
  const anchorEl = document.createElement("div");
  anchorEl.setAttribute("aria-hidden", "true");
  anchorEl.tabIndex = -1;
  anchorEl.className = "pointer-events-none absolute top-0 left-0 h-0 w-0";
  hostContainer.appendChild(anchorEl);

  let currentTarget: GraphMenuTarget | null = null;
  let dismissedTarget: GraphMenuTarget | null = null;
  let menu: VanillaMenu | null = null;
  let destroyed = false;

  const ensureMenu = (target: GraphMenuTarget): VanillaMenu => {
    const items = buildItems(target, callbacks);
    if (!menu) {
      menu = mountVanillaMenu({
        open: true,
        modal: "pointer",
        triggerEl: anchorEl,
        side: "bottom",
        align: "start",
        sideOffset: 0,
        alignOffset: 0,
        items,
        onOpenChange: (nextOpen) => {
          if (!nextOpen && !destroyed) {
            dismissedTarget = currentTarget;
            menu?.setOpen(false);
          }
        },
      });
      return menu;
    }
    menu.update({ items, open: true });
    return menu;
  };

  return {
    update(target) {
      if (destroyed) return;
      currentTarget = target;
      if (!target) {
        menu?.setOpen(false);
        return;
      }
      if (dismissedTarget === target) return;
      anchorEl.style.left = `${target.x + 2}px`;
      anchorEl.style.top = `${target.y + 2}px`;
      ensureMenu(target);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      menu?.destroy();
      menu = null;
      anchorEl.remove();
    },
  };
}
