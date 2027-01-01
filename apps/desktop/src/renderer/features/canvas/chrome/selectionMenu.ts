/**
 * Native floating Canvas selection menu built on vanilla UI primitives.
 * Anchors above the selection bbox, clamps inside the viewport, and hides
 * while the canvas is dragging, resizing, editing, or read-only.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaMenu,
  mountVanillaTooltip,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaMenu,
  type VanillaMenuEntry,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { SelectionMode } from "../engine/snapping";
import { CANVAS_COLOR_PRESETS, resolveCanvasColor } from "../lib/colors";
import type { CanvasNode } from "../types";

export type CanvasLineDirection = "none-none" | "none-arrow" | "arrow-arrow";
export type CanvasGroupBackgroundAction =
  | "set-background" | "replace-background" | "remove-background"
  | "style-cover" | "style-ratio" | "style-repeat";

export interface CanvasSelectionNodeInfo {
  readonly id: string;
  readonly type: CanvasNode["type"];
  readonly color?: string;
  readonly label?: string;
  readonly background?: string;
  readonly backgroundStyle?: "cover" | "ratio" | "repeat";
  readonly editable?: boolean;
}

export interface CanvasSelectionEdgeInfo {
  readonly id: string;
  readonly color?: string;
  readonly label?: string;
  readonly fromEnd?: "none" | "arrow";
  readonly toEnd?: "none" | "arrow";
}

export interface CanvasSelectionState {
  readonly anchor: { readonly x: number; readonly y: number } | null;
  readonly selectionRect?: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  } | null;
  readonly hidden?: boolean;
  readonly dragging?: boolean;
  readonly resizing?: boolean;
  readonly editing?: boolean;
  readonly readOnly?: boolean;
  readonly nodes: readonly CanvasSelectionNodeInfo[];
  readonly edges: readonly CanvasSelectionEdgeInfo[];
}

export interface CanvasSelectionMenuActions {
  readonly onDelete: () => void;
  readonly onColorChange: (color: string | undefined) => void;
  readonly onZoomToSelection: () => void;
  readonly onCreateGroup?: () => void;
  readonly onEditNode?: (nodeId: string) => void;
  readonly onEditGroupLabel?: (groupId: string) => void;
  readonly onGroupBackground?: (groupId: string, action: CanvasGroupBackgroundAction) => void;
  readonly onApplySelectionMode?: (mode: SelectionMode, scope: { readonly groupId?: string }) => void;
  readonly onLineDirectionChange?: (edgeId: string, direction: CanvasLineDirection) => void;
  readonly onEditEdgeLabel?: (edgeId: string) => void;
  readonly onRemoveEdgeLabel?: (edgeId: string) => void;
}

export interface CanvasSelectionMenuHandle {
  readonly element: HTMLElement | null;
  sync(state: CanvasSelectionState): void;
  destroy(): void;
}

const ACTION_BUTTON_CLASS =
  "flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] p-0 text-[var(--sat-text-secondary)] transition-colors hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] active:bg-[var(--sat-wash-active)]";
const ACTION_BUTTON_ACTIVE_CLASS = "bg-[var(--sat-wash-hover)] text-[var(--sat-text-primary)]";
const MENU_SURFACE_CLASS =
  "relative flex items-center gap-0.5 rounded-[8px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)]";
const SUBMENU_CLASS = "canvas-submenu";
const MENU_CONTENT_CLASS =
  "z-50 min-w-44 rounded-[8px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none";
const FALLBACK_WIDTH = 160;
const FALLBACK_HEIGHT = 36;
const VIEWPORT_MARGIN = 10;
const ANCHOR_GAP = 8;

const ALIGN_MODE_ITEMS: ReadonlyArray<{
  readonly value: SelectionMode;
  readonly label: string;
  readonly icon: string;
}> = [
  { value: "left", label: "Align left", icon: "align-start-vertical" },
  { value: "center", label: "Align center", icon: "align-center-vertical" },
  { value: "right", label: "Align right", icon: "align-end-vertical" },
  { value: "top", label: "Align top", icon: "align-start-horizontal" },
  { value: "middle", label: "Align middle", icon: "align-center-horizontal" },
  { value: "bottom", label: "Align bottom", icon: "align-end-horizontal" },
  { value: "arrange-h", label: "Arrange in a row", icon: "stack-horizontal" },
  { value: "arrange-v", label: "Arrange in a column", icon: "stack-vertical" },
  { value: "arrange-grid", label: "Arrange in a grid", icon: "layout-grid" },
  { value: "distribute-h", label: "Distribute horizontal spacing", icon: "distribute-space-horizontal" },
  { value: "distribute-v", label: "Distribute vertical spacing", icon: "distribute-space-vertical" },
  { value: "justify-h", label: "Justify horizontally", icon: "stretch-horizontal" },
  { value: "justify-v", label: "Justify vertically", icon: "stretch-vertical" },
];

const GROUP_BACKGROUND_ITEMS: ReadonlyArray<{ readonly value: CanvasGroupBackgroundAction; readonly label: string }> = [
  { value: "set-background", label: "Set background" },
  { value: "replace-background", label: "Replace background" },
  { value: "remove-background", label: "Remove background" },
  { value: "style-cover", label: "Style: cover" },
  { value: "style-ratio", label: "Style: ratio" },
  { value: "style-repeat", label: "Style: repeat" },
];

const LINE_DIRECTION_ITEMS: ReadonlyArray<{ readonly value: CanvasLineDirection; readonly label: string }> = [
  { value: "none-none", label: "Nondirectional" },
  { value: "none-arrow", label: "Unidirectional" },
  { value: "arrow-arrow", label: "Bidirectional" },
];

function icon(name: string, size = 15, stroke = 1.75, className?: string): SVGSVGElement | null {
  return createIconSvg(name, { size, stroke, ...(className ? { className } : {}) });
}

function checkIcon(): SVGSVGElement | null {
  return icon("check", 14, 2, "shrink-0 text-[var(--sat-accent-primary)]");
}

function directionOf(edge: CanvasSelectionEdgeInfo): CanvasLineDirection {
  const from = edge.fromEnd ?? "none";
  const to = edge.toEnd ?? "arrow";
  if (from === "arrow" && to === "arrow") return "arrow-arrow";
  if (from === "none" && to === "none") return "none-none";
  return "none-arrow";
}

function selectionSignature(state: CanvasSelectionState): string {
  return JSON.stringify({
    nodes: state.nodes.map((n) => ({
      id: n.id, type: n.type, color: n.color ?? null, label: n.label ?? null,
      background: n.background ?? null, backgroundStyle: n.backgroundStyle ?? null, editable: n.editable ?? null,
    })),
    edges: state.edges.map((e) => ({
      id: e.id, color: e.color ?? null, label: e.label ?? null,
      fromEnd: e.fromEnd ?? null, toEnd: e.toEnd ?? null,
    })),
  });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function mountCanvasSelectionMenu(
  containerEl: HTMLElement,
  actions: CanvasSelectionMenuActions,
): CanvasSelectionMenuHandle {
  let destroyed = false;
  let colorOpen = false;
  let current: CanvasSelectionState = { anchor: null, nodes: [], edges: [] };
  let renderedSignature = "";
  let root: HTMLDivElement | null = null;
  const controls: Array<VanillaControl<unknown>> = [];
  const menus: VanillaMenu[] = [];
  const tooltips: VanillaTooltip[] = [];

  const clearRendered = () => {
    for (const tooltip of tooltips) tooltip.destroy();
    tooltips.length = 0;
    for (const menu of menus) menu.destroy();
    menus.length = 0;
    for (const control of controls) control.destroy();
    controls.length = 0;
    root?.remove();
    root = null;
  };
  const destroyRendered = () => {
    clearRendered();
    colorOpen = false;
    renderedSignature = "";
  };

  const positionMenu = () => {
    if (!root || !current.anchor) return;
    const rect = root.getBoundingClientRect();
    const width = rect.width || root.offsetWidth || FALLBACK_WIDTH;
    const height = rect.height || root.offsetHeight || FALLBACK_HEIGHT;
    const viewportWidth = containerEl.clientWidth || window.innerWidth || 0;
    const viewportHeight = containerEl.clientHeight || window.innerHeight || 0;
    const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN);
    const maxTop = Math.max(VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN);
    const left = clamp(current.anchor.x - width / 2, VIEWPORT_MARGIN, maxLeft);
    const top = clamp(current.anchor.y - height - ANCHOR_GAP, VIEWPORT_MARGIN, maxTop);
    root.style.left = `${Math.round(left)}px`;
    root.style.top = `${Math.round(top)}px`;
    const submenu = root.querySelector<HTMLElement>("[data-canvas-color-popover]");
    if (submenu) {
      const subWidth = submenu.offsetWidth || 42;
      const subHeight = submenu.offsetHeight || 252;
      const selRight = current.selectionRect ? Math.max(left + width, current.selectionRect.right) : left + width;
      const selLeft = current.selectionRect ? Math.min(left, current.selectionRect.left) : left;
      const gap = 8;
      const fitsRight = selRight + gap + subWidth + VIEWPORT_MARGIN <= viewportWidth;
      submenu.classList.toggle("mod-left", !fitsRight);
      if (fitsRight) {
        submenu.style.left = `${Math.round(selRight + gap - left)}px`;
        submenu.style.right = "auto";
      } else {
        submenu.style.left = "auto";
        submenu.style.right = `${Math.round(left + width - (selLeft - gap))}px`;
      }
      const maxSubTop = Math.max(VIEWPORT_MARGIN, viewportHeight - subHeight - VIEWPORT_MARGIN);
      const desiredTop = clamp(top, VIEWPORT_MARGIN, maxSubTop);
      submenu.style.top = `${Math.round(desiredTop - top)}px`;
    }
  };

  const build = (): HTMLDivElement => {
    const menuRoot = document.createElement("div");
    menuRoot.setAttribute("data-canvas-selection-menu", "");
    menuRoot.className = "nodrag nopan absolute z-20";
    const stop = (event: Event) => event.stopPropagation();
    menuRoot.addEventListener("pointerdown", stop);
    menuRoot.addEventListener("mousedown", stop);

    const toolbar = document.createElement("div");
    toolbar.setAttribute("role", "toolbar");
    toolbar.setAttribute("tabindex", "-1");
    toolbar.setAttribute("aria-label", "Selection actions");
    toolbar.className = MENU_SURFACE_CLASS;
    menuRoot.appendChild(toolbar);

    const addTooltip = (triggerEl: HTMLElement, text: string, side: "top" | "bottom" | "right" | "left") => {
      tooltips.push(mountVanillaTooltip({ triggerEl, text, side }));
    };

    const addAction = (
      action: string,
      label: string,
      iconName: string,
      onClick: () => void,
      active = false,
    ): VanillaControl<VanillaButtonOptions> => {
      const control = mountVanillaButton({
        type: "button",
        ariaLabel: label,
        className: `${ACTION_BUTTON_CLASS}${active ? ` ${ACTION_BUTTON_ACTIVE_CLASS}` : ""}`,
        attributes: {
          "data-canvas-selection-action": action,
          ...(active ? { "data-active": "true" } : {}),
        },
        onClick: () => {
          if (!destroyed) onClick();
        },
      });
      const glyph = icon(iconName);
      if (glyph) control.element.appendChild(glyph);
      addTooltip(control.element, label, "top");
      controls.push(control as VanillaControl<unknown>);
      toolbar.appendChild(control.element);
      return control;
    };

    const addMenuTrigger = (
      action: string,
      label: string,
      iconName: string,
      items: VanillaMenuEntry[],
      onSelect: (value: string) => void,
    ) => {
      const menu = mountVanillaMenu({
        ariaLabel: label,
        triggerClassName: ACTION_BUTTON_CLASS,
        triggerAttributes: { type: "button", "data-canvas-selection-action": action },
        className: MENU_CONTENT_CLASS,
        side: "bottom",
        align: "center",
        sideOffset: 6,
        items,
        onOpenChange: (open) => menu.setOpen(open),
        onAction: (value) => {
          menu.setOpen(false);
          if (!destroyed) onSelect(value);
        },
      });
      if (menu.trigger) {
        const glyph = icon(iconName);
        if (glyph) menu.trigger.appendChild(glyph);
        addTooltip(menu.trigger, label, "top");
        toolbar.appendChild(menu.trigger);
      }
      menus.push(menu);
    };

    const addAlignMenu = (groupId?: string) => {
      const entries: VanillaMenuEntry[] = [];
      ALIGN_MODE_ITEMS.forEach((item, index) => {
        if (index === 3 || index === 6 || index === 9 || index === 11) {
          entries.push({ kind: "separator", id: `align-sep-${index}` });
        }
        entries.push({
          value: item.value,
          label: item.label,
          icon: icon(item.icon, 16, 1.6),
        });
      });
      addMenuTrigger("align", "Align, arrange, distribute, justify", "align-start-vertical", entries, (value) => {
        actions.onApplySelectionMode?.(value as SelectionMode, { groupId });
      });
    };

    addAction("delete", "Delete", "trash", () => actions.onDelete());
    addAction("color", "Color", "palette", () => {
      colorOpen = !colorOpen;
      renderCurrent();
    }, colorOpen);
    addAction("zoom", "Zoom to selection", "focus2", () => actions.onZoomToSelection());

    const nodes = current.nodes;
    const edges = current.edges;
    const singleNode = nodes.length === 1 && edges.length === 0 ? nodes[0] : undefined;
    const singleGroup = singleNode?.type === "group" ? singleNode : undefined;
    const firstEdge = edges[0];

    if (nodes.length >= 2) {
      addAction("group", "Create group", "create-group", () => actions.onCreateGroup?.());
      addAlignMenu();
    }

    if (singleGroup) {
      addAlignMenu(singleGroup.id);
      const backgroundItems: VanillaMenuEntry[] = GROUP_BACKGROUND_ITEMS.map((item) => ({
        value: item.value,
        label: item.label,
        trailingIcon:
          (item.value === "style-cover" && singleGroup.backgroundStyle === "cover") ||
          (item.value === "style-ratio" && singleGroup.backgroundStyle === "ratio") ||
          (item.value === "style-repeat" && singleGroup.backgroundStyle === "repeat")
            ? checkIcon()
            : null,
      }));
      backgroundItems.splice(3, 0, { kind: "separator", id: "bg-style" });
      addMenuTrigger("background", "Background", "photo", backgroundItems, (value) => {
        actions.onGroupBackground?.(singleGroup.id, value as CanvasGroupBackgroundAction);
      });
      addAction("edit-label", "Edit label", "pencil", () => actions.onEditGroupLabel?.(singleGroup.id));
    }

    if (firstEdge) {
      const direction = directionOf(firstEdge);
      addMenuTrigger(
        "line-direction",
        "Line direction",
        "arrows-exchange",
        LINE_DIRECTION_ITEMS.map((item) => ({
          value: item.value,
          label: item.label,
          trailingIcon: item.value === direction ? checkIcon() : null,
        })),
        (value) => actions.onLineDirectionChange?.(firstEdge.id, value as CanvasLineDirection),
      );
      addAction("edit-label", "Edit label", "pencil", () => actions.onEditEdgeLabel?.(firstEdge.id));
      if (edges.some((edge) => Boolean(edge.label))) {
        addAction("remove-label", "Remove label", "close", () => actions.onRemoveEdgeLabel?.(firstEdge.id));
      }
    }

    if (singleNode && singleNode.type !== "group" && (singleNode.editable ?? true)) {
      addAction("edit", "Edit", "pencil", () => actions.onEditNode?.(singleNode.id));
    }

    if (colorOpen) {
      const submenu = document.createElement("div");
      submenu.setAttribute("data-canvas-color-popover", "");
      submenu.setAttribute("role", "toolbar");
      submenu.setAttribute("tabindex", "-1");
      submenu.setAttribute("aria-label", "Selection color");
      submenu.className = SUBMENU_CLASS;
      const selectedColor = singleNode?.color ?? nodes[0]?.color ?? firstEdge?.color ?? undefined;
      const customHex = selectedColor?.startsWith("#") ? selectedColor : "";
      const circleButton = (
        colorValue: string | undefined,
        colorAttr: string,
        ariaLabel: string,
        onClick: () => void,
        active: boolean,
      ) => {
        const button = mountVanillaButton({
          type: "button",
          ariaLabel,
          className: `canvas-color-picker-item${active ? " is-active" : ""}`,
          attributes: {
            "data-canvas-color": colorAttr,
          },
          onClick: () => {
            if (!destroyed) onClick();
          },
        });
        if (colorValue) {
          button.element.style.backgroundColor = colorValue;
          button.element.style.setProperty("--canvas-color", colorValue);
        } else {
          button.element.style.backgroundColor = "var(--sat-text-muted)";
          button.element.style.setProperty("--canvas-color", "var(--sat-text-muted)");
        }
        addTooltip(button.element, ariaLabel, "right");
        controls.push(button as VanillaControl<unknown>);
        submenu.appendChild(button.element);
        return button;
      };
      circleButton(
        undefined, "", "Clear color",
        () => actions.onColorChange(undefined),
        !selectedColor,
      );
      for (const preset of CANVAS_COLOR_PRESETS) {
        circleButton(
          resolveCanvasColor(preset.id), preset.id, `${preset.label} color`,
          () => actions.onColorChange(preset.id),
          selectedColor === preset.id,
        );
      }
      const customLabel = document.createElement("label");
      customLabel.setAttribute("aria-label", "Custom color");
      customLabel.className = `canvas-color-picker-item canvas-color-picker-custom${
        selectedColor?.startsWith("#") ? " is-active" : ""
      }`;
      if (selectedColor?.startsWith("#")) {
        customLabel.style.backgroundColor = selectedColor;
        customLabel.style.setProperty("--canvas-color", selectedColor);
      }
      const colorInput = document.createElement("input");
      colorInput.type = "color";
      colorInput.value = customHex;
      colorInput.setAttribute("aria-label", "Custom color picker");
      colorInput.className = "sr-only";
      colorInput.addEventListener("input", () => {
        if (!destroyed) actions.onColorChange(colorInput.value);
      });
      customLabel.appendChild(colorInput);
      addTooltip(customLabel, "Custom color", "right");
      submenu.appendChild(customLabel);
      toolbar.appendChild(submenu);
    }

    return menuRoot;
  };

  function renderCurrent(): void {
    clearRendered();
    root = build();
    containerEl.appendChild(root);
    if (current.anchor) positionMenu();
  }

  return {
    get element() {
      return root;
    },
    sync(next) {
      if (destroyed) return;
      current = { ...next };
      const editingGroupLabel =
        Boolean(current.editing) &&
        current.nodes.length === 1 &&
        current.nodes[0]?.type === "group";
      const hidden =
        Boolean(current.hidden) || Boolean(current.dragging) || Boolean(current.resizing) ||
        (Boolean(current.editing) && !editingGroupLabel) || Boolean(current.readOnly) || !current.anchor ||
        (current.nodes.length === 0 && current.edges.length === 0);
      if (hidden) {
        destroyRendered();
        return;
      }
      const signature = selectionSignature(current);
      if (!root || signature !== renderedSignature) {
        renderedSignature = signature;
        renderCurrent();
      }
      positionMenu();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      destroyRendered();
    },
  };
}
