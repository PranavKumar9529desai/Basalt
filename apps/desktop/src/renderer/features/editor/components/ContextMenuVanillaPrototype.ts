import { COMMANDS, type MenuItemNode } from "@workspace/commands";
import { HIGHLIGHT_COLORS } from "@workspace/editor";
import { GLYPHS, glyphSvg, resolveIconName } from "@workspace/ui/components/icons";
import {
  isComposerGridOptionSelected,
  moveComposerGridHighlight,
} from "../lib/composerGrid";

const contentClass = "context-menu-prototype-content";
const rowClass = "context-menu-prototype-row";
const commandMetadata = new Map(COMMANDS.map((command) => [command.id, command]));

export interface ContextMenuVanillaAction {
  type: "action";
  label: string;
  icon?: string;
  disabled?: boolean;
  onSelect: () => void;
}

export type ContextMenuVanillaNode = MenuItemNode | ContextMenuVanillaAction;

function iconMarkup(node: ContextMenuVanillaNode): string | null {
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
      return `<span class="context-menu-prototype-swatch" style="background:${highlight.swatch || "transparent"};box-shadow:${highlight.swatch ? "none" : "inset 0 0 0 1px var(--sat-layout-border)"}"></span>`;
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

/** Mounts a throwaway imperative menu for renderer timing and screenshot comparison. */
export function mountContextMenuVanillaPrototype(args: {
  x: number;
  y: number;
  tree: ContextMenuVanillaNode[];
  close: () => void;
  run: (id: string, ...args: unknown[]) => void;
}): () => void {
  const root = document.createElement("div");
  root.className = contentClass;
  root.setAttribute("role", "menu");
  root.dataset.slot = "context-menu-content";
  root.setAttribute("aria-label", "Editor context menu (vanilla prototype)");
  root.tabIndex = -1;
  root.style.left = `${args.x}px`;
  root.style.top = `${args.y}px`;

  const addRows = (parent: HTMLElement, nodes: ContextMenuVanillaNode[]) => {
    for (const node of nodes) {
      if (node.type === "separator") {
        const separator = document.createElement("div");
        separator.setAttribute("role", "separator");
        separator.className = "context-menu-prototype-separator";
        parent.append(separator);
        continue;
      }
      const row = document.createElement("div");
      const picker = node.type === "command" ? node.command.contextMenu?.picker : undefined;
      const commandId = node.type === "command" ? node.command.id : undefined;
      const hasSubmenu = node.type === "submenu" || Boolean(picker);
      const checked = node.type === "command" ? node.checked : undefined;
      const disabled =
        (node.type === "command" || node.type === "action") && node.disabled === true;
      row.className = rowClass;
      row.setAttribute("role", checked === undefined ? "menuitem" : "menuitemcheckbox");
      row.tabIndex = -1;
      row.setAttribute("aria-disabled", String(disabled));
      if (checked !== undefined) row.setAttribute("aria-checked", String(checked));
      const slot = document.createElement("span");
      slot.className = "context-menu-prototype-icon";
      slot.innerHTML = iconMarkup(node) ?? "";
      row.append(slot);
      const label = document.createElement("span");
      label.className = "context-menu-prototype-label";
      const labelText = node.type === "submenu" ? node.title : node.label;
      label.textContent = labelText;
      row.setAttribute("aria-label", labelText);
      row.append(label);
      if (checked !== undefined) {
        const indicator = document.createElement("span");
        indicator.className = "context-menu-prototype-check";
        if (checked) indicator.innerHTML = glyphSvg("check", 16, 1.75);
        row.append(indicator);
      }
      if (hasSubmenu) {
        const arrow = document.createElement("span");
        arrow.className = "context-menu-prototype-arrow";
        arrow.innerHTML = glyphSvg("chevron-right", 16, 1.75);
        row.append(arrow);
        const submenu = document.createElement("div");
        submenu.className = `${contentClass} context-menu-prototype-submenu`;
        submenu.setAttribute("role", "menu");
        submenu.dataset.slot = "context-menu-sub-content";
        submenu.setAttribute("aria-label", node.type === "submenu" ? node.title : node.label);
        if (node.type === "submenu") {
          addRows(submenu, node.children);
        } else if (picker) {
          let highlight = Math.max(0, picker.options.findIndex((option) => option.id === picker.value));
          const header = document.createElement("div");
          header.className = "context-menu-prototype-picker-header";
          const title = document.createElement("span");
          title.textContent = "Insert table";
          const value = document.createElement("span");
          const updateValue = () => { value.textContent = picker.options[highlight]?.label ?? ""; };
          updateValue();
          header.append(title, value);
          submenu.append(header);
          const grid = document.createElement("div");
          grid.className = "context-menu-prototype-grid";
          grid.setAttribute("role", "listbox");
          grid.setAttribute("aria-label", "Table size");
          grid.setAttribute("aria-multiselectable", "true");
          grid.tabIndex = -1;
          grid.style.gridTemplateColumns = `repeat(${picker.columns}, 28px)`;
          const cells: HTMLElement[] = [];
          const updateGrid = () => {
            cells.forEach((cell, index) => {
              const inSelection = isComposerGridOptionSelected(index, highlight, picker.columns);
              cell.setAttribute("aria-selected", String(inSelection));
              cell.dataset.active = String(index === highlight);
              cell.dataset.selected = String(inSelection);
            });
            updateValue();
          };
          const pick = (optionId: string) => {
            if (commandId) args.run(commandId, optionId);
          };
          picker.options.forEach((option, index) => {
            const cell = document.createElement("div");
            cell.setAttribute("role", "option");
            cell.setAttribute("aria-label", option.label);
            cell.tabIndex = -1;
            cell.addEventListener("pointerenter", () => { highlight = index; updateGrid(); });
            cell.addEventListener("click", () => pick(option.id));
            cells.push(cell);
            grid.append(cell);
          });
          grid.addEventListener("keydown", (event) => {
            let next = highlight;
            if (event.key === "ArrowRight") next += 1;
            else if (event.key === "ArrowLeft") next -= 1;
            else if (event.key === "ArrowDown") next += picker.columns;
            else if (event.key === "ArrowUp") next -= picker.columns;
            else if (event.key === "Enter") {
              const option = picker.options[highlight];
              if (option) pick(option.id);
              event.preventDefault();
              event.stopPropagation();
              return;
            } else return;
            event.preventDefault();
            event.stopPropagation();
            highlight = moveComposerGridHighlight(highlight, next - highlight, picker.options.length);
            updateGrid();
          });
          row.addEventListener("pointerenter", () => grid.focus({ preventScroll: true }));
          updateGrid();
          submenu.append(grid);
        }
        row.append(submenu);
        row.addEventListener("pointerenter", () => {
          for (const active of root.querySelectorAll<HTMLElement>(`.${rowClass}[data-open="true"]`)) {
            if (active !== row && !active.contains(row)) delete active.dataset.open;
          }
          row.dataset.open = "true";
        });
        row.addEventListener("focus", () => row.dataset.open = "true");
      } else {
        row.addEventListener("click", () => {
          if (node.type === "action") {
            if (!node.disabled) node.onSelect();
          } else if (node.type === "command" && !node.disabled) {
            args.run(node.command.id);
          }
        });
      }
      parent.append(row);
    }
  };

  addRows(root, args.tree);
  root.addEventListener("pointerleave", (event) => {
    if (event.relatedTarget instanceof Node && root.contains(event.relatedTarget)) return;
    for (const active of root.querySelectorAll<HTMLElement>(`.${rowClass}[data-open="true"]`)) {
      delete active.dataset.open;
    }
    args.close();
  });
  const style = document.createElement("style");
  style.dataset.contextMenuVanillaPrototype = "true";
  style.textContent = `
    .${contentClass}{position:fixed;z-index:9999;box-sizing:border-box;width:max-content;max-width:min(20rem,calc(100vw - 1.5rem));padding:.375rem;border:1px solid var(--sat-layout-border);border-radius:var(--sat-radius-md);background:var(--sat-surface-2);color:var(--sat-text-primary);box-shadow:var(--sat-shadow-lg);outline:none;font:inherit}
    .${rowClass}{position:relative;display:flex;align-items:center;gap:.5rem;min-height:0;padding:.25rem .5rem;border-radius:var(--sat-radius-sm);cursor:pointer;user-select:none;font:inherit;font-size:var(--sat-type-body);line-height:1.25rem}
    .${rowClass}:hover,.${rowClass}:focus-visible,.${rowClass}[data-open=true]{background:var(--sat-surface-3)}
    .${rowClass}[aria-disabled=true]{opacity:.5;pointer-events:none}
    .context-menu-prototype-icon{display:flex;width:1rem;height:1rem;flex:none;align-items:center;justify-content:center;color:var(--sat-text-muted)}
    .context-menu-prototype-icon svg{width:1rem;height:1rem}
    .context-menu-prototype-swatch{display:block;width:.875rem;height:.875rem;border-radius:999px}
    .context-menu-prototype-label{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .context-menu-prototype-arrow{display:flex;width:1rem;height:1rem;flex:none;align-items:center;justify-content:center;margin-left:auto}
    .context-menu-prototype-arrow svg{width:1rem;height:1rem}
    .${rowClass}[role=menuitemcheckbox]{padding-right:2rem}
    .context-menu-prototype-check{position:absolute;right:.5rem;display:flex;width:1rem;height:1rem;align-items:center;justify-content:center}
    .context-menu-prototype-check svg{width:1rem;height:1rem}
    .context-menu-prototype-grid{display:grid;gap:.25rem;padding:.5rem}
    .context-menu-prototype-picker-header{display:flex;align-items:center;justify-content:space-between;gap:.5rem;padding:.5rem .75rem .25rem;font-size:var(--sat-type-compact);font-weight:500;color:var(--sat-text-primary)}
    .context-menu-prototype-picker-header span:first-child{color:var(--sat-text-muted)}
    .context-menu-prototype-grid{gap:.25rem;padding:.25rem .5rem .5rem}
    .context-menu-prototype-grid [role=option]{width:28px;height:28px;border:1px solid var(--sat-layout-border);cursor:pointer}
    .context-menu-prototype-grid [role=option][data-selected=true]{background:var(--sat-editor-selection)}
    .context-menu-prototype-grid [role=option][data-active=true]{background:var(--sat-editor-accent)}
    .context-menu-prototype-grid [role=option]:hover{outline:1px solid var(--sat-text-primary)}
    .context-menu-prototype-separator{height:1px;margin:.25rem -.375rem;background:var(--sat-layout-border)}
    .${contentClass} .context-menu-prototype-submenu{display:none;position:absolute;left:calc(100% + .25rem);top:-.375rem}
    .${contentClass}.context-menu-prototype-submenu{min-width:10rem}
    .context-menu-prototype-submenu>.${rowClass}{line-height:1.25rem}
    .${rowClass}[data-open=true]>.context-menu-prototype-submenu{display:block}
  `;
  document.head.append(style);
  document.body.append(root);
  const rect = root.getBoundingClientRect();
  root.style.left = `${Math.max(8, Math.min(args.x, innerWidth - rect.width - 8))}px`;
  root.style.top = `${Math.max(8, Math.min(args.y, innerHeight - rect.height - 8))}px`;
  root.focus({ preventScroll: true });
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); args.close(); }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const rows = [...root.querySelectorAll<HTMLElement>(`:scope > .${rowClass}`)];
      const current = rows.indexOf(document.activeElement as HTMLElement);
      rows[(current + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length]?.focus();
    }
  };
  const onOutside = (event: PointerEvent) => { if (!root.contains(event.target as Node)) args.close(); };
  root.addEventListener("keydown", onKey);
  document.addEventListener("pointerdown", onOutside, true);
  return () => {
    root.removeEventListener("keydown", onKey);
    document.removeEventListener("pointerdown", onOutside, true);
    root.remove();
    style.remove();
  };
}
