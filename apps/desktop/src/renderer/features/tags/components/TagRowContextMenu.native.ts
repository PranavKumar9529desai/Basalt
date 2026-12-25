/**
 * Native row context menu for the Tags pane (ADR-0151), backed by one
 * pointer-anchored `mountVanillaMenu`. The first menu carries rename/delete/
 * browse/search/color/pin actions; choosing Tag Color swaps the open menu's
 * items to the color palette (the vanilla adapter has no nested submenu).
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaMenu,
  type VanillaMenu,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";

const TAG_COLOR_CHOICES = [
  { label: "Blue", value: "var(--sat-accent-blue)" },
  { label: "Green", value: "var(--sat-accent-green)" },
  { label: "Orange", value: "var(--sat-accent-orange)" },
  { label: "Purple", value: "var(--sat-accent-purple)" },
  { label: "Red", value: "var(--sat-accent-red)" },
  { label: "Yellow", value: "var(--sat-accent-yellow)" },
] as const;

export interface TagContextTarget {
  readonly full: string;
  readonly pinned: boolean;
  readonly canRename: boolean;
}

export interface TagContextMenuCallbacks {
  onRename(full: string): void;
  onDelete(full: string): void;
  onBrowse(full: string): void;
  onSearch(full: string): void;
  onColor(full: string, color: string | null): void;
  onTogglePinned(full: string): void;
}

export interface TagContextMenuHandle {
  open(target: TagContextTarget, x?: number, y?: number): void;
  close(): void;
  destroy(): void;
}

function icon(name: string): SVGSVGElement | null {
  return createIconSvg(name, { size: 13, stroke: 1.75, className: "shrink-0" });
}

function swatch(color: string): HTMLSpanElement {
  const dot = document.createElement("span");
  dot.className = "size-3 shrink-0 rounded-full";
  dot.style.backgroundColor = color;
  return dot;
}

function mainItems(target: TagContextTarget): VanillaMenuEntry[] {
  const items: VanillaMenuEntry[] = [];
  if (target.canRename) {
    items.push(
      { value: "rename", label: "Rename Tag", icon: icon("pencil") },
      {
        value: "delete",
        label: "Delete Tag",
        destructive: true,
        icon: icon("trash"),
      },
    );
  }
  items.push(
    { value: "browse", label: "Browse notes", icon: icon("list-search") },
    { value: "search", label: "Search notes", icon: icon("search") },
    {
      value: "color",
      label: "Tag Color",
      icon: icon("tag"),
      closeOnSelect: false,
    },
    {
      value: "pin",
      label: target.pinned ? "Unpin Tag" : "Pin Tag",
      icon: icon("tag"),
    },
  );
  return items;
}

function colorItems(): VanillaMenuEntry[] {
  return [
    ...TAG_COLOR_CHOICES.map((choice) => ({
      value: `color:${choice.value}`,
      label: choice.label,
      icon: swatch(choice.value),
    })),
    { value: "color:null", label: "Clear color" },
  ];
}

export function mountTagContextMenu(
  callbacks: TagContextMenuCallbacks,
): TagContextMenuHandle {
  const anchorEl = document.createElement("div");
  anchorEl.setAttribute("aria-hidden", "true");
  anchorEl.setAttribute("data-tag-menu-anchor", "");
  anchorEl.tabIndex = -1;
  anchorEl.style.position = "fixed";
  anchorEl.style.width = "0px";
  anchorEl.style.height = "0px";
  anchorEl.style.pointerEvents = "none";
  anchorEl.style.left = "0px";
  anchorEl.style.top = "0px";
  document.body.appendChild(anchorEl);

  let target: TagContextTarget | null = null;
  let mode: "main" | "color" = "main";
  let disposed = false;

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
      "aria-label": "Tag menu",
    },
    onOpenChange: (open) => {
      if (!open && !disposed) {
        target = null;
        mode = "main";
        menu?.setOpen(false);
      }
    },
    onAction: (value) => {
      if (disposed || !target) return;
      const current = target;
      if (mode === "main") {
        if (value === "color") {
          mode = "color";
          menu?.update({ items: colorItems(), open: true });
          return;
        }
        close();
        switch (value) {
          case "rename":
            callbacks.onRename(current.full);
            break;
          case "delete":
            callbacks.onDelete(current.full);
            break;
          case "browse":
            callbacks.onBrowse(current.full);
            break;
          case "search":
            callbacks.onSearch(current.full);
            break;
          case "pin":
            callbacks.onTogglePinned(current.full);
            break;
          default:
            break;
        }
        return;
      }
      close();
      if (value === "color:null") {
        callbacks.onColor(current.full, null);
      } else if (value.startsWith("color:")) {
        callbacks.onColor(current.full, value.slice("color:".length));
      }
    },
  });

  const close = (): void => {
    target = null;
    mode = "main";
    menu?.setOpen(false);
  };

  return {
    open(nextTarget, x = 0, y = 0) {
      if (disposed) return;
      target = nextTarget;
      mode = "main";
      anchorEl.style.left = `${x + 2}px`;
      anchorEl.style.top = `${y + 2}px`;
      menu?.update({ items: mainItems(nextTarget), open: true });
    },
    close,
    destroy() {
      if (disposed) return;
      disposed = true;
      target = null;
      menu?.destroy();
      menu = null;
      anchorEl.remove();
    },
  };
}
