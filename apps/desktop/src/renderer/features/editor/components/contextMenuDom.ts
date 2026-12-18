import { COMMANDS, type MenuItemNode } from "@workspace/commands";
import { HIGHLIGHT_COLORS } from "@workspace/editor";
import { GLYPHS, glyphSvg, resolveIconName } from "@workspace/ui/components/icons";
import { placePanel } from "../lib/contextMenuPlacement";
import { createTableSizePicker } from "./tableSizePicker";

/** Rows the editor builds itself (spelling suggestions, embed actions). */
export interface ContextMenuDomAction {
  type: "action";
  label: string;
  icon?: string;
  disabled?: boolean;
  onSelect: () => void;
}

export type ContextMenuDomNode = MenuItemNode | ContextMenuDomAction;

export interface MountContextMenuArgs {
  x: number;
  y: number;
  tree: ContextMenuDomNode[];
  close: () => void;
  run: (id: string, ...args: unknown[]) => void;
}

interface Panel {
  el: HTMLElement;
  trigger: HTMLElement | null;
}

const commandMetadata = new Map(COMMANDS.map((command) => [command.id, command]));

function iconMarkup(node: ContextMenuDomNode): string | null {
  let iconName: string | undefined;
  if (node.type === "submenu" && node.icon && typeof node.icon === "object" && "props" in node.icon) {
    const name = (node.icon as { props?: { name?: unknown } }).props?.name;
    if (typeof name === "string") iconName = resolveIconName(name);
  } else if (node.type === "action") {
    iconName = resolveIconName(node.icon);
  } else if (node.type === "command") {
    const highlight = HIGHLIGHT_COLORS.find(
      (color) => `editor:highlight-${color.id}` === node.command.id,
    );
    if (highlight) {
      const swatch = document.createElement("span");
      swatch.className = "context-menu-swatch";
      swatch.style.backgroundColor = highlight.swatch || "transparent";
      if (!highlight.swatch) swatch.style.boxShadow = "inset 0 0 0 1px var(--sat-layout-border)";
      return swatch.outerHTML;
    }
    const icon = node.command.icon;
    const props = icon && typeof icon === "object" && "props" in icon ? icon.props : undefined;
    const elementName = props && typeof props === "object" && "name" in props ? props.name : undefined;
    const metadataName = commandMetadata.get(node.command.id)?.icon;
    iconName = resolveIconName(
      metadataName ?? (typeof elementName === "string" ? elementName : undefined),
    );
  }
  return iconName && iconName in GLYPHS
    ? glyphSvg(iconName as keyof typeof GLYPHS, 16, 1.75)
    : null;
}

function labelOf(node: Exclude<ContextMenuDomNode, { type: "separator" }>): string {
  return node.type === "submenu" ? node.title : node.label;
}

/**
 * Imperative context menu: one fixed-position panel per level, each placed
 * against its trigger and clamped into the viewport, with roving focus and the
 * menu keyboard model. Mounted at body level so no editor container clips it
 * (ADR-0136 amendment).
 */
export function mountContextMenu({
  x,
  y,
  tree,
  close,
  run,
}: MountContextMenuArgs): () => void {
  const panels: Panel[] = [];
  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let typeahead = "";
  let typeaheadAt = 0;
  let submenuSeq = 0;

  const rows = (panel: HTMLElement): HTMLElement[] =>
    [...panel.querySelectorAll<HTMLElement>(':scope > [role^="menuitem"]')];

  const enabled = (row: HTMLElement): boolean =>
    row.getAttribute("aria-disabled") !== "true";

  const focusRow = (row: HTMLElement): void => {
    for (const sibling of rows(row.parentElement as HTMLElement)) {
      sibling.tabIndex = sibling === row ? 0 : -1;
    }
    // No preventScroll: a tall panel scrolls the highlighted row into view.
    row.focus();
  };

  const focusFirst = (panel: Panel): void => {
    // Only a grid that belongs to this panel directly: submenu grids are
    // nested in rows and still display:none, and focus() on those is a no-op.
    const grid = panel.el.querySelector<HTMLElement>(
      ':scope > [data-menu-grid] [role="listbox"]',
    );
    if (grid) {
      grid.focus({ preventScroll: true });
      return;
    }
    const first = rows(panel.el).find(enabled);
    if (first) focusRow(first);
    else panel.el.focus({ preventScroll: true });
  };

  const place = (
    el: HTMLElement,
    anchor: { x: number; y: number; width: number; height: number },
    preferred: "beside" | "below",
  ): void => {
    const rect = el.getBoundingClientRect();
    const placement = placePanel(
      anchor,
      { width: rect.width, height: rect.height },
      {
        width: document.documentElement.clientWidth,
        height: document.documentElement.clientHeight,
      },
      preferred,
    );
    el.style.left = `${Math.round(placement.x)}px`;
    el.style.top = `${Math.round(placement.y)}px`;
  };

  const removePanelsFrom = (index: number, restoreFocus: boolean): void => {
    if (index <= 0 || index >= panels.length) return;
    const removed = panels.splice(index);
    const active = document.activeElement;
    for (const entry of removed) {
      entry.el.style.display = "none";
      entry.trigger?.setAttribute("aria-expanded", "false");
    }
    // A pointer can close a panel the keyboard had entered, so focus goes
    // back to the trigger before the rows are hidden.
    const hadFocus = removed.some((entry) => active && entry.el.contains(active));
    if (restoreFocus || hadFocus) {
      removed[0]?.trigger?.focus({ preventScroll: true });
    }
  };

  const closeDeeperThan = (container: HTMLElement): void => {
    const index = panels.findIndex((entry) => entry.el === container);
    if (index !== -1) removePanelsFrom(index + 1, false);
  };

  const createPanel = (
    nodes: ContextMenuDomNode[],
    trigger: HTMLElement | null,
  ): Panel => {
    const el = document.createElement("div");
    el.className = "context-menu";
    el.setAttribute("role", "menu");
    el.tabIndex = -1;
    const panel: Panel = { el, trigger };

    const openSubmenu = (
      row: HTMLElement,
      submenu: HTMLElement,
      focus: boolean,
    ): void => {
      closeDeeperThan(el);
      if (submenu.style.display === "block") {
        if (focus) focusFirst({ el: submenu, trigger: row });
        return;
      }
      submenu.style.display = "block";
      submenu.style.visibility = "hidden";
      place(submenu, row.getBoundingClientRect(), "beside");
      submenu.style.visibility = "";
      row.setAttribute("aria-expanded", "true");
      panels.push({ el: submenu, trigger: row });
      if (focus) focusFirst({ el: submenu, trigger: row });
    };

    for (const node of nodes) {
      if (node.type === "separator") {
        const separator = document.createElement("div");
        separator.className = "context-menu-separator";
        separator.setAttribute("role", "separator");
        el.append(separator);
        continue;
      }

      const row = document.createElement("div");
      row.className = "context-menu-row";
      row.tabIndex = -1;
      row.setAttribute("aria-label", labelOf(node));

      const picker = node.type === "command" ? node.command.contextMenu?.picker : undefined;
      const submenuNodes = node.type === "submenu" ? node.children : undefined;
      const hasSubmenu = Boolean(submenuNodes) || Boolean(picker);
      const checked = node.type === "command" ? node.checked : undefined;
      const disabled = (node.type === "command" || node.type === "action") && node.disabled === true;

      row.setAttribute("role", checked === undefined ? "menuitem" : "menuitemcheckbox");
      if (checked !== undefined) row.setAttribute("aria-checked", String(checked));
      if (disabled) row.setAttribute("aria-disabled", "true");

      const iconSlot = document.createElement("span");
      iconSlot.className = "context-menu-icon";
      iconSlot.innerHTML = iconMarkup(node) ?? "";
      const label = document.createElement("span");
      label.className = "context-menu-label";
      label.textContent = labelOf(node);
      row.append(iconSlot, label);

      if (checked !== undefined) {
        const check = document.createElement("span");
        check.className = "context-menu-check";
        if (checked) check.innerHTML = glyphSvg("check", 16, 1.75);
        row.append(check);
      }

      if (hasSubmenu) {
        const arrow = document.createElement("span");
        arrow.className = "context-menu-arrow";
        arrow.innerHTML = glyphSvg("chevron-right", 16, 1.75);
        row.append(arrow);
        row.setAttribute("aria-haspopup", "menu");
        row.setAttribute("aria-expanded", "false");

        const submenu = createPanel(submenuNodes ?? [], row).el;
        submenu.classList.add("context-menu-submenu");
        submenu.dataset.slot = "context-menu-sub-content";
        submenu.setAttribute("aria-label", labelOf(node));
        submenu.style.display = "none";
        submenuSeq += 1;
        submenu.id = `context-menu-submenu-${submenuSeq}`;
        row.setAttribute("aria-controls", submenu.id);

        if (picker) {
          const commandId = (node as Extract<MenuItemNode, { type: "command" }>).command.id;
          submenu.append(
            createTableSizePicker({
              options: picker.options,
              columns: picker.columns,
              value: picker.value,
              onPick: (optionId) => run(commandId, optionId),
            }),
          );
        }
        row.append(submenu);

        row.addEventListener("pointerenter", () => openSubmenu(row, submenu, false));
        row.addEventListener("click", (event) => {
          if ((event.target as HTMLElement).closest('[role^="menuitem"]') !== row) return;
          openSubmenu(row, submenu, true);
        });
        row.addEventListener("keydown", (event) => {
          // Keydown from a row inside this submenu bubbles through here; only
          // the trigger row itself opens it.
          if (event.target !== row) return;
          if (event.key === "ArrowRight" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            openSubmenu(row, submenu, true);
          }
        });
      } else {
        row.addEventListener("pointerenter", () => closeDeeperThan(el));
        row.addEventListener("click", () => {
          if (disabled) return;
          if (node.type === "action") node.onSelect();
          else if (node.type === "command") run(node.command.id);
        });
      }

      el.append(row);
    }
    return panel;
  };

  const root = createPanel(tree, null);
  root.el.dataset.slot = "context-menu-content";
  root.el.setAttribute("aria-label", "Editor context menu");
  document.body.append(root.el);
  place(root.el, { x, y, width: 0, height: 0 }, "below");
  panels.push(root);
  focusFirst(root);

  const move = (delta: number): void => {
    const list = rows(panels[panels.length - 1].el);
    if (list.length === 0) return;
    const current = list.indexOf(document.activeElement as HTMLElement);
    const start = current === -1 ? (delta > 0 ? -1 : 0) : current;
    for (let step = 1; step <= list.length; step += 1) {
      const index = ((start + delta * step) % list.length + list.length) % list.length;
      if (enabled(list[index])) {
        focusRow(list[index]);
        return;
      }
    }
  };

  const edge = (last: boolean): void => {
    const list = rows(panels[panels.length - 1].el).filter(enabled);
    const row = last ? list[list.length - 1] : list[0];
    if (row) focusRow(row);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) return;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        move(1);
        break;
      case "ArrowUp":
        event.preventDefault();
        move(-1);
        break;
      case "Home":
        event.preventDefault();
        edge(false);
        break;
      case "End":
        event.preventDefault();
        edge(true);
        break;
      case "ArrowLeft": {
        const deepest = panels[panels.length - 1];
        if (deepest.trigger) {
          event.preventDefault();
          removePanelsFrom(panels.length - 1, true);
        }
        break;
      }
      case "Escape": {
        event.preventDefault();
        const deepest = panels[panels.length - 1];
        if (deepest.trigger) removePanelsFrom(panels.length - 1, true);
        else close();
        break;
      }
      case "Enter":
      case " ": {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active.getAttribute("role")?.startsWith("menuitem")) {
          event.preventDefault();
          active.click();
        }
        break;
      }
      case "Tab":
        event.preventDefault();
        close();
        break;
      default: {
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
        const now = Date.now();
        typeahead = now - typeaheadAt > 600 ? event.key : typeahead + event.key;
        typeaheadAt = now;
        const candidates = rows(panels[panels.length - 1].el).filter(enabled);
        const find = (prefix: string) =>
          candidates.find((row) =>
            (row.getAttribute("aria-label") ?? "")
              .toLowerCase()
              .startsWith(prefix.toLowerCase()),
          );
        // A repeated letter ("cc") that matches nothing falls back to the
        // last key instead of getting stuck on a dead buffer.
        const match = find(typeahead) ?? (typeahead.length > 1 ? find(event.key) : undefined);
        if (match) focusRow(match);
      }
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target;
    if (target instanceof Node && root.el.contains(target)) return;
    close();
  };
  const onWindowBlur = (): void => close();
  const onWindowResize = (): void => close();
  const onScroll = (event: Event): void => {
    const target = event.target;
    if (target instanceof HTMLElement && target.classList.contains("context-menu")) {
      closeDeeperThan(target);
    }
  };

  document.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("blur", onWindowBlur);
  window.addEventListener("resize", onWindowResize);
  root.el.addEventListener("keydown", onKeyDown);
  root.el.addEventListener("scroll", onScroll, true);

  return () => {
    const active = document.activeElement;
    document.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("blur", onWindowBlur);
    window.removeEventListener("resize", onWindowResize);
    root.el.removeEventListener("keydown", onKeyDown);
    root.el.removeEventListener("scroll", onScroll, true);
    root.el.remove();
    const menuHadFocus = !active || active === document.body || root.el.contains(active);
    if (previousFocus?.isConnected && menuHadFocus) {
      previousFocus.focus({ preventScroll: true });
    }
  };
}
