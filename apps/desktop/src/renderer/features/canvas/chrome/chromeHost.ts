/**
 * Native Vanilla TS Canvas chrome host: bottom card dock, top-right controls
 * with Quick Settings, floating selection menu, edge-drop menu, and context
 * menu, all over `@workspace/ui` vanilla primitives.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton, mountVanillaMenu, mountVanillaPopover, mountVanillaTooltip,
  type VanillaButtonOptions, type VanillaControl, type VanillaMenu,
  type VanillaMenuEntry, type VanillaPopover, type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { ZOOM_STEP } from "../engine/camera";
import type { CanvasNode } from "../types";
import {
  mountCanvasSelectionMenu, type CanvasSelectionMenuActions, type CanvasSelectionState,
} from "./selectionMenu";

export const CANVAS_CARD_MENU_MIME = "application/x-basalt-canvas-card";
export type CanvasCardMenuKind = "text" | "note" | "media";
type Point = { readonly x: number; readonly y: number };

export interface CanvasChromeState {
  readonly readOnly?: boolean; readonly canUndo?: boolean; readonly canRedo?: boolean;
  readonly zoom?: number; readonly snapToGrid?: boolean; readonly snapToObjects?: boolean;
  readonly selection?: CanvasSelectionState;
}

export interface CanvasChromeActions extends CanvasSelectionMenuActions {
  readonly onAddTextCard: (at?: Point) => void; readonly onAddNote: (at?: Point) => void;
  readonly onAddMedia: (at?: Point) => void; readonly onZoomBy: (delta: number) => void;
  readonly onResetZoom: () => void; readonly onZoomToFit: () => void;
  readonly onUndo: () => void; readonly onRedo: () => void;
  readonly onToggleReadOnly: () => void;
  readonly onSnapToGridChange?: (enabled: boolean) => void;
  readonly onSnapToObjectsChange?: (enabled: boolean) => void;
}

export interface CanvasEdgeDropHandlers {
  readonly onAddCard: () => void; readonly onAddNote: () => void;
  readonly onAddMedia: () => void; readonly onDismiss?: () => void;
}

export type CanvasContextTarget =
  | { readonly kind: "background"; readonly wx: number; readonly wy: number }
  | {
      readonly kind: "node"; readonly id: string; readonly nodeType?: CanvasNode["type"];
      readonly editable?: boolean; readonly canConvertToFile?: boolean;
    }
  | { readonly kind: "edge"; readonly id: string; readonly label?: string };

export interface CanvasContextMenuHandlers {
  readonly onAddCard?: (wx: number, wy: number) => void;
  readonly onAddNote?: (at?: Point) => void; readonly onAddMedia?: (at?: Point) => void;
  readonly onAddLink?: (wx: number, wy: number) => void;
  readonly onAddGroup?: (wx: number, wy: number) => void; readonly onPaste?: () => void;
  readonly onEditNode?: (nodeId: string) => void; readonly onConvertToFile?: (nodeId: string) => void;
  readonly onGroupSelection?: () => void; readonly onDeleteSelection?: () => void;
  readonly onEditEdgeLabel?: (edgeId: string) => void;
  readonly onFollowConnection?: (edgeId: string) => void;
  readonly onDeleteEdge?: (edgeId: string) => void; readonly onDismiss?: () => void;
}

export interface CanvasMenuHandle { dismiss(): void; }

export interface CanvasChromeHost {
  sync(state: CanvasChromeState): void;
  showEdgeDropMenu(anchor: Point, handlers: CanvasEdgeDropHandlers): CanvasMenuHandle;
  showContextMenu(target: CanvasContextTarget, anchor: Point, handlers: CanvasContextMenuHandlers): CanvasMenuHandle;
  destroy(): void;
}

interface AnchoredMenuOptions {
  readonly parent: HTMLElement;
  readonly anchor: Point;
  readonly fixed: boolean;
  readonly ariaLabel: string;
  readonly marker: string;
  readonly className: string;
  readonly items: readonly VanillaMenuEntry[];
  readonly onAction: (value: string) => void;
  readonly onDismiss?: () => void;
}

const CARD_BUTTON_CLASS =
  "flex h-10 w-10 cursor-pointer items-center justify-center rounded-[6px] p-0 text-[var(--sat-text-secondary)] transition-[transform,background-color,color] hover:-translate-y-0.5 hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] active:translate-y-0 active:bg-[var(--sat-wash-active)] disabled:pointer-events-none disabled:opacity-40";
const CONTROL_BUTTON_CLASS =
  "flex h-8 w-8 cursor-pointer items-center justify-center rounded-none p-0 text-[var(--sat-text-secondary)] transition-colors hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] active:bg-[var(--sat-wash-active)] disabled:pointer-events-none disabled:opacity-40";
const CONTROL_GROUP_CLASS =
  "flex flex-col divide-y divide-[var(--sat-layout-divider)] overflow-hidden rounded-[8px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] shadow-[var(--sat-shadow-md)]";
const MENU_CONTENT_CLASS =
  "z-50 min-w-48 max-w-[min(20rem,calc(100vw-1.5rem))] rounded-[8px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none";
const COMPACT_MENU_CLASS =
  "z-50 min-w-[190px] rounded-[8px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none";
const HELP_POPOVER_CLASS =
  "z-50 w-[260px] rounded-[8px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-3 shadow-[var(--sat-shadow-lg)] sat-type-compact text-[var(--sat-text-primary)]";

const SHORTCUTS: ReadonlyArray<readonly [string, string]> = [
  ["Double-click canvas", "Add text card"], ["Space + drag", "Pan canvas"],
  ["Middle mouse / right drag", "Pan canvas"], ["Ctrl/Cmd + Z", "Undo"],
  ["Ctrl/Cmd + Shift + Z / Ctrl+Y", "Redo"], ["Delete / Backspace", "Delete selection"],
  ["Ctrl/Cmd + C / V", "Copy / paste"],
];

const menuIcon = (name: string): SVGSVGElement | null =>
  createIconSvg(name, { size: 15, stroke: 1.5, className: "shrink-0" });
const checkIcon = (): SVGSVGElement | null =>
  createIconSvg("check", { size: 14, stroke: 2, className: "shrink-0 text-[var(--sat-accent-primary)]" });
const formatZoomPercent = (zoom: number): string => {
  const scale = 2 ** zoom;
  return `${Math.round((Number.isFinite(scale) ? scale : 1) * 100)}%`;
};

function openAnchoredMenu(options: AnchoredMenuOptions): CanvasMenuHandle {
  const anchorEl = document.createElement("div");
  anchorEl.setAttribute("aria-hidden", "true");
  anchorEl.style.cssText = `position:${options.fixed ? "fixed" : "absolute"};left:${options.anchor.x}px;top:${options.anchor.y}px;width:0;height:0;pointer-events:none`;
  options.parent.appendChild(anchorEl);
  let closed = false;
  let actionHandled = false;
  let menu: VanillaMenu | null = null;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    dismiss(true);
  };
  const onMouseDown = (event: MouseEvent) => {
    const target = event.target as Node | null;
    if (target && (menu?.content?.contains(target) || anchorEl.contains(target))) return;
    dismiss(true);
  };
  const cleanup = () => {
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("mousedown", onMouseDown, true);
    menu?.destroy();
    menu = null;
    anchorEl.remove();
  };
  const dismiss = (notify: boolean) => {
    if (closed) return;
    closed = true;
    cleanup();
    if (notify) options.onDismiss?.();
  };
  menu = mountVanillaMenu({
    open: true, modal: "pointer", triggerEl: anchorEl, side: "bottom", align: "start", sideOffset: 4,
    ariaLabel: options.ariaLabel, className: options.className,
    contentAttributes: { [options.marker]: "", "aria-label": options.ariaLabel },
    items: [...options.items],
    onOpenChange: (open) => {
      if (open || actionHandled) return;
      queueMicrotask(() => {
        if (!actionHandled) dismiss(true);
      });
    },
    onAction: (value) => {
      actionHandled = true;
      dismiss(false);
      options.onAction(value);
      options.onDismiss?.();
    },
  });
  menu.setOpen(true);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("mousedown", onMouseDown, true);
  return { dismiss: () => dismiss(true) };
}

export function mountCanvasChromeHost(
  wrapperEl: HTMLElement,
  actions: CanvasChromeActions,
): CanvasChromeHost {
  let destroyed = false;
  let state: CanvasChromeState = {
    readOnly: false, canUndo: false, canRedo: false, zoom: 0, snapToGrid: true, snapToObjects: true,
  };
  const tooltips: VanillaTooltip[] = [];
  const controls: Array<VanillaControl<unknown>> = [];
  const menus: VanillaMenu[] = [];
  let activeMenu: CanvasMenuHandle | null = null;
  const addTooltip = (triggerEl: HTMLElement, text: string, side: "top" | "left" | "bottom") => {
    tooltips.push(mountVanillaTooltip({ triggerEl, text, side }));
  };

  const cardMenuEl = document.createElement("div");
  cardMenuEl.setAttribute("data-canvas-card-menu", "");
  cardMenuEl.setAttribute("role", "toolbar");
  cardMenuEl.setAttribute("aria-label", "Add canvas card");
  cardMenuEl.className =
    "absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)]";

  const cardButtons = new Map<CanvasCardMenuKind, VanillaControl<VanillaButtonOptions>>();
  const addCardButton = (
    kind: CanvasCardMenuKind, label: string, iconName: string, onClick: () => void,
  ) => {
    const button = mountVanillaButton({
      type: "button", ariaLabel: label, className: CARD_BUTTON_CLASS,
      attributes: { "data-canvas-card-menu-item": kind, draggable: "true" },
      onClick: () => { if (!destroyed && !state.readOnly) onClick(); },
    });
    const glyph = createIconSvg(iconName, { size: 20, stroke: 1.75 });
    if (glyph) button.element.appendChild(glyph);
    button.element.draggable = true;
    button.element.addEventListener("dragstart", (event) => {
      const drag = event as DragEvent;
      if (destroyed || state.readOnly) { drag.preventDefault(); return; }
      drag.stopPropagation();
      if (drag.dataTransfer) {
        drag.dataTransfer.effectAllowed = "copy";
        drag.dataTransfer.setData(CANVAS_CARD_MENU_MIME, kind);
        drag.dataTransfer.setData("text/plain", "");
      }
    });
    addTooltip(button.element, label, "top");
    controls.push(button as VanillaControl<unknown>);
    cardButtons.set(kind, button);
    cardMenuEl.appendChild(button.element);
  };
  addCardButton("text", "Add text card", "file-text", () => actions.onAddTextCard());
  addCardButton("note", "Add note from vault", "note", () => actions.onAddNote());
  addCardButton("media", "Add media from vault", "photo", () => actions.onAddMedia());

  const controlsEl = document.createElement("div");
  controlsEl.setAttribute("data-canvas-controls", "");
  controlsEl.className = "absolute top-11 right-3 z-10 flex flex-col gap-2";

  const makeGroup = (name: string): HTMLDivElement => {
    const group = document.createElement("div");
    group.className = CONTROL_GROUP_CLASS;
    group.setAttribute("data-canvas-controls-group", name);
    controlsEl.appendChild(group);
    return group;
  };

  const settingsGroup = makeGroup("settings");
  const buildQuickItems = (): VanillaMenuEntry[] => [
    { value: "snap-grid", label: "Snap to grid", trailingIcon: state.snapToGrid ? checkIcon() : null },
    { value: "snap-objects", label: "Snap to objects", trailingIcon: state.snapToObjects ? checkIcon() : null },
    { kind: "separator", id: "quick-readonly-sep" },
    { value: "toggle-readonly", label: "Read-only", trailingIcon: state.readOnly ? checkIcon() : null },
  ];
  const handleQuickAction = (value: string) => {
    if (value === "snap-grid") {
      const next = !state.snapToGrid;
      state = { ...state, snapToGrid: next };
      actions.onSnapToGridChange?.(next);
    } else if (value === "snap-objects") {
      const next = !state.snapToObjects;
      state = { ...state, snapToObjects: next };
      actions.onSnapToObjectsChange?.(next);
    } else if (value === "toggle-readonly") {
      actions.onToggleReadOnly();
    }
    quickSettingsMenu.update({ items: buildQuickItems() });
  };
  const quickSettingsMenu = mountVanillaMenu({
    ariaLabel: "Quick settings", triggerClassName: CONTROL_BUTTON_CLASS,
    triggerAttributes: { type: "button", "data-canvas-controls-control": "settings" },
    className: MENU_CONTENT_CLASS, side: "left", align: "start", sideOffset: 6,
    items: buildQuickItems(),
    onOpenChange: (open) => quickSettingsMenu.setOpen(open),
    onAction: (value) => {
      quickSettingsMenu.setOpen(false);
      if (!destroyed) handleQuickAction(value);
    },
  });
  if (quickSettingsMenu.trigger) {
    const glyph = createIconSvg("settings", { size: 16, stroke: 1.75 });
    if (glyph) quickSettingsMenu.trigger.appendChild(glyph);
    addTooltip(quickSettingsMenu.trigger, "Quick settings", "left");
    settingsGroup.appendChild(quickSettingsMenu.trigger);
  }
  menus.push(quickSettingsMenu);

  const unlockBtn = mountVanillaButton({
    type: "button", ariaLabel: "Unlock canvas", className: CONTROL_BUTTON_CLASS,
    attributes: { "data-canvas-controls-control": "unlock" },
    onClick: () => { if (!destroyed) actions.onToggleReadOnly(); },
  });
  const unlockGlyph = createIconSvg("circle-stop", {
    size: 16, stroke: 1.75, className: "text-[var(--sat-accent-primary)]",
  });
  if (unlockGlyph) unlockBtn.element.appendChild(unlockGlyph);
  addTooltip(unlockBtn.element, "Unlock canvas", "left");
  controls.push(unlockBtn as VanillaControl<unknown>);
  settingsGroup.appendChild(unlockBtn.element);
  const makeControlButton = (
    label: string, iconName: string | null, text: string | null, onClick: () => void,
  ): VanillaControl<VanillaButtonOptions> => {
    const button = mountVanillaButton({
      type: "button", ariaLabel: label, className: CONTROL_BUTTON_CLASS,
      onClick: () => { if (!destroyed) onClick(); },
    });
    if (iconName) {
      const glyph = createIconSvg(iconName, { size: 16, stroke: 1.75 });
      if (glyph) button.element.appendChild(glyph);
    }
    if (text !== null) {
      const labelEl = document.createElement("span");
      labelEl.className = "sat-type-compact leading-none tabular-nums";
      labelEl.textContent = text;
      button.element.appendChild(labelEl);
    }
    addTooltip(button.element, label, "left");
    controls.push(button as VanillaControl<unknown>);
    return button;
  };
  const zoomGroup = makeGroup("zoom");
  const zoomInBtn = makeControlButton("Zoom in", "plus", null, () => actions.onZoomBy(ZOOM_STEP));
  const resetZoomBtn = makeControlButton("Reset zoom", null, formatZoomPercent(0), () => actions.onResetZoom());
  const zoomFitBtn = makeControlButton("Zoom to fit", "focus2", null, () => actions.onZoomToFit());
  const zoomOutBtn = makeControlButton("Zoom out", "minus", null, () => actions.onZoomBy(-ZOOM_STEP));
  zoomGroup.append(zoomInBtn.element, resetZoomBtn.element, zoomFitBtn.element, zoomOutBtn.element);
  const historyGroup = makeGroup("history");
  const undoBtn = makeControlButton("Undo", null, "↶", () => actions.onUndo());
  const redoBtn = makeControlButton("Redo", null, "↷", () => actions.onRedo());
  undoBtn.element.querySelector("span")!.className = "sat-type-title leading-none";
  redoBtn.element.querySelector("span")!.className = "sat-type-title leading-none";
  historyGroup.append(undoBtn.element, redoBtn.element);
  const helpGroup = makeGroup("help");
  const helpBtn = mountVanillaButton({
    type: "button", ariaLabel: "Canvas shortcuts", className: CONTROL_BUTTON_CLASS,
    attributes: { "data-canvas-controls-control": "help" },
  });
  const helpText = document.createElement("span");
  helpText.className = "sat-type-title leading-none";
  helpText.textContent = "?";
  helpBtn.element.appendChild(helpText);
  controls.push(helpBtn as VanillaControl<unknown>);
  const fillHelpContent = (content: HTMLDivElement) => {
    content.replaceChildren();
    const title = document.createElement("div");
    title.className = "mb-2 sat-type-compact font-semibold";
    title.textContent = "Canvas shortcuts";
    const list = document.createElement("ul");
    list.className = "flex flex-col gap-1.5";
    for (const [keys, action] of SHORTCUTS) {
      const row = document.createElement("li");
      row.className = "flex items-start justify-between gap-3";
      const keyEl = document.createElement("span");
      keyEl.className = "text-[var(--sat-text-muted)]";
      keyEl.textContent = keys;
      const actionEl = document.createElement("span");
      actionEl.className = "text-right";
      actionEl.textContent = action;
      row.append(keyEl, actionEl);
      list.appendChild(row);
    }
    content.append(title, list);
  };
  const helpPopover: VanillaPopover = mountVanillaPopover({
    triggerEl: helpBtn.element, open: false, side: "left", align: "end", sideOffset: 8,
    className: HELP_POPOVER_CLASS,
    contentAttributes: { "data-canvas-help-popover": "", "aria-label": "Canvas shortcuts" },
    onOpenChange: (open) => helpPopover.setOpen(open),
    onContentChange: (content) => { if (content) fillHelpContent(content); },
  });
  helpGroup.appendChild(helpBtn.element);

  const selectionMenu = mountCanvasSelectionMenu(wrapperEl, actions);
  wrapperEl.append(cardMenuEl, controlsEl);

  const updateControls = () => {
    const readOnly = Boolean(state.readOnly);
    for (const button of cardButtons.values()) {
      button.update({ disabled: readOnly });
      button.element.draggable = !readOnly;
    }
    const trigger = quickSettingsMenu.trigger;
    if (trigger) { trigger.hidden = readOnly; trigger.style.display = readOnly ? "none" : ""; }
    unlockBtn.element.hidden = !readOnly;
    unlockBtn.element.style.display = readOnly ? "" : "none";
    if (readOnly) quickSettingsMenu.setOpen(false);
    quickSettingsMenu.update({ items: buildQuickItems() });
    const zoomLabel = resetZoomBtn.element.querySelector("span");
    if (zoomLabel) zoomLabel.textContent = formatZoomPercent(state.zoom ?? 0);
    undoBtn.update({ disabled: !state.canUndo });
    redoBtn.update({ disabled: !state.canRedo });
  };
  const closeActiveMenu = () => { activeMenu?.dismiss(); activeMenu = null; };

  const buildContextItems = (target: CanvasContextTarget): VanillaMenuEntry[] => {
    if (target.kind === "background") {
      return [
        { value: "add-card", label: "Add text card", icon: menuIcon("file-text") },
        { value: "add-note", label: "Add note from vault", icon: menuIcon("note") },
        { value: "add-media", label: "Add media from vault", icon: menuIcon("photo") },
        { value: "add-link", label: "Add web link", icon: menuIcon("link") },
        { value: "add-group", label: "Add group", icon: menuIcon("border-corner-rounded") },
        { kind: "separator", id: "ctx-paste" },
        { value: "paste", label: "Paste", icon: menuIcon("clipboard") },
      ];
    }
    if (target.kind === "node") {
      const items: VanillaMenuEntry[] = [];
      if (target.editable !== false) {
        items.push({ value: "edit-node", label: "Edit", icon: menuIcon("pencil") });
      }
      if (target.canConvertToFile ?? (target.nodeType === undefined || target.nodeType === "text")) {
        items.push({ value: "convert-to-file", label: "Convert to file", icon: menuIcon("file-text") });
      }
      items.push(
        { value: "group", label: "Group", icon: menuIcon("border-corner-rounded") },
        { kind: "separator", id: "ctx-node-delete" },
        { value: "delete", label: "Delete", destructive: true, icon: menuIcon("trash") },
      );
      return items;
    }
    return [
      { value: "edit-label", label: "Edit label", icon: menuIcon("pencil") },
      { value: "follow-connection", label: "Follow connection", icon: menuIcon("follow-link") },
      { kind: "separator", id: "ctx-edge-delete" },
      { value: "delete", label: "Delete", destructive: true, icon: menuIcon("trash") },
    ];
  };

  return {
    sync(next) {
      if (destroyed) return;
      state = { ...state, ...next };
      updateControls();
      const selection = state.selection ?? { anchor: null, nodes: [], edges: [] };
      selectionMenu.sync({ ...selection, readOnly: Boolean(state.readOnly) });
    },
    showEdgeDropMenu(anchor, handlers) {
      if (destroyed) return { dismiss: () => {} };
      closeActiveMenu();
      const handle = openAnchoredMenu({
        parent: wrapperEl, anchor, fixed: false, ariaLabel: "Add connected card",
        marker: "data-canvas-edge-drop-menu", className: COMPACT_MENU_CLASS,
        items: [
          { value: "card", label: "Add card", icon: menuIcon("file-text") },
          { value: "note", label: "Add note from vault", icon: menuIcon("note") },
          { value: "media", label: "Add media from vault", icon: menuIcon("photo") },
        ],
        onAction: (value) => {
          if (value === "card") handlers.onAddCard();
          else if (value === "note") handlers.onAddNote();
          else if (value === "media") handlers.onAddMedia();
        },
        onDismiss: handlers.onDismiss,
      });
      activeMenu = handle;
      return handle;
    },
    showContextMenu(target, anchor, handlers) {
      if (destroyed) return { dismiss: () => {} };
      closeActiveMenu();
      const handle = openAnchoredMenu({
        parent: document.body, anchor, fixed: true, ariaLabel: "Canvas context menu",
        marker: "data-canvas-context-menu", className: MENU_CONTENT_CLASS,
        items: buildContextItems(target),
        onAction: (value) => {
          if (target.kind === "background") {
            if (value === "add-card") handlers.onAddCard?.(target.wx, target.wy);
            else if (value === "add-note") handlers.onAddNote?.({ x: target.wx, y: target.wy });
            else if (value === "add-media") handlers.onAddMedia?.({ x: target.wx, y: target.wy });
            else if (value === "add-link") handlers.onAddLink?.(target.wx, target.wy);
            else if (value === "add-group") handlers.onAddGroup?.(target.wx, target.wy);
            else if (value === "paste") handlers.onPaste?.();
            return;
          }
          if (target.kind === "node") {
            if (value === "edit-node") handlers.onEditNode?.(target.id);
            else if (value === "convert-to-file") handlers.onConvertToFile?.(target.id);
            else if (value === "group") handlers.onGroupSelection?.();
            else if (value === "delete") handlers.onDeleteSelection?.();
            return;
          }
          if (value === "edit-label") handlers.onEditEdgeLabel?.(target.id);
          else if (value === "follow-connection") handlers.onFollowConnection?.(target.id);
          else if (value === "delete") {
            if (handlers.onDeleteEdge) handlers.onDeleteEdge(target.id);
            else handlers.onDeleteSelection?.();
          }
        },
        onDismiss: handlers.onDismiss,
      });
      activeMenu = handle;
      return handle;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      closeActiveMenu();
      selectionMenu.destroy();
      helpPopover.destroy();
      for (const menu of menus) menu.destroy();
      menus.length = 0;
      for (const tooltip of tooltips) tooltip.destroy();
      tooltips.length = 0;
      for (const control of controls) control.destroy();
      controls.length = 0;
      cardMenuEl.remove();
      controlsEl.remove();
    },
  };
}
