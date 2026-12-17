import type { Extension } from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";
import {
  findHighlightNode,
  formatBold,
  formatCode,
  formatHeading,
  formatHighlight,
  formatItalic,
  formatLink,
  formatStrikethrough,
  highlightColorAt,
  isFormatActive,
} from "./formatting";
import {
  HIGHLIGHT_COLORS,
  type HighlightColorId,
} from "../pure/highlight-colors";
import { DisposableStore } from "@workspace/utils";

interface ToolbarSubAction {
  id: string;
  label: string;
  /** CSS color for the leading dot; absent = hollow (the default color). */
  swatchColor?: string;
  /** Highlight color this row applies, for the active marker. */
  color?: HighlightColorId;
  run: (view: EditorView) => boolean;
}

interface ToolbarAction {
  id: string;
  label: string;
  shortcut?: string;
  iconHtml: string;
  run?: (view: EditorView) => boolean;
  popover?: ToolbarSubAction[];
  dividerBefore?: boolean;
}

const isMac =
  typeof navigator !== "undefined" && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? "⌘" : "Ctrl+";

const TOOLBAR_ACTIONS: ToolbarAction[] = [
  {
    id: "bold",
    label: "Bold",
    shortcut: `${mod}B`,
    iconHtml: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"></path><path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"></path></svg>`,
    run: formatBold,
  },
  {
    id: "italic",
    label: "Italic",
    shortcut: `${mod}I`,
    iconHtml: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="4" x2="10" y2="4"></line><line x1="14" y1="20" x2="5" y2="20"></line><line x1="15" y1="4" x2="9" y2="20"></line></svg>`,
    run: formatItalic,
  },
  {
    id: "strikethrough",
    label: "Strikethrough",
    shortcut: isMac ? "⌘⇧X" : "Ctrl+Shift+X",
    iconHtml: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4H9a3 3 0 0 0-2.83 4"></path><path d="M14 12a4 4 0 0 1 0 8H6"></path><line x1="4" y1="12" x2="20" y2="12"></line></svg>`,
    run: formatStrikethrough,
  },
  {
    id: "code",
    label: "Inline code",
    shortcut: "`",
    iconHtml: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>`,
    run: formatCode,
  },
  {
    id: "highlight",
    label: "Highlight",
    shortcut: "==",
    iconHtml: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 11-6 6v3h3l6-6"></path><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"></path></svg>`,
    popover: HIGHLIGHT_COLORS.map((color) => ({
      id: `highlight-${color.id}`,
      label: color.label,
      color: color.id,
      swatchColor: color.swatch || undefined,
      // `formatHighlight` with an id swaps the marker in place (or clears it
      // for "default"); it does not toggle the highlight off.
      run: (v) => formatHighlight(v, color.id),
    })),
  },
  {
    id: "link",
    label: "Link",
    shortcut: `${mod}L`,
    iconHtml: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>`,
    run: formatLink,
  },
  {
    id: "heading",
    label: "Heading",
    shortcut: "H1-H3",
    iconHtml: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12h12"></path><path d="M6 4v16"></path><path d="M18 4v16"></path></svg>`,
    run: formatHeading,
    dividerBefore: true,
  },
];

const FLOATING_TOOLBAR_THEME = EditorView.baseTheme({
  ".cm-floating-toolbar": {
    position: "absolute",
    display: "inline-flex",
    alignItems: "center",
    gap: "2px",
    padding: "3px 4px",
    backgroundColor: "var(--sat-surface-1, #1e1e24)",
    border: "1px solid var(--sat-layout-border, rgba(255, 255, 255, 0.12))",
    borderRadius: "var(--sat-radius-md, 6px)",
    boxShadow: "0 6px 20px rgba(0, 0, 0, 0.4)",
    zIndex: "50",
    pointerEvents: "auto",
    userSelect: "none",
    transition: "opacity 100ms ease",
  },
  ".cm-floating-toolbar-btn": {
    position: "relative",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "28px",
    height: "28px",
    padding: "0",
    borderRadius: "var(--sat-radius-sm, 4px)",
    border: "none",
    background: "transparent",
    color: "var(--sat-text-secondary, #94a3b8)",
    cursor: "pointer",
    lineHeight: "1",
    transition: "background-color 80ms ease, color 80ms ease",
  },
  ".cm-floating-toolbar-btn[data-active='true']": {
    backgroundColor: "var(--sat-surface-3, rgba(255, 255, 255, 0.15))",
    color: "var(--sat-accent-primary, #6366f1)",
  },
  ".cm-floating-toolbar-btn:hover": {
    backgroundColor: "var(--sat-surface-3, rgba(255, 255, 255, 0.08))",
    color: "var(--sat-text-primary, #ffffff)",
  },
  ".cm-floating-toolbar-btn:active": {
    backgroundColor: "var(--sat-surface-3, rgba(255, 255, 255, 0.15))",
    color: "var(--sat-accent-primary, #6366f1)",
  },
  ".cm-floating-toolbar-btn::after": {
    content: "attr(data-tooltip)",
    position: "absolute",
    bottom: "calc(100% + 6px)",
    left: "50%",
    transform: "translateX(-50%) translateY(2px)",
    padding: "3px 7px",
    backgroundColor: "var(--sat-surface-2, #1e1e24)",
    color: "var(--sat-text-primary, #ffffff)",
    border: "1px solid var(--sat-layout-border, rgba(255, 255, 255, 0.12))",
    borderRadius: "var(--sat-radius-sm, 4px)",
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
    fontWeight: "500",
    whiteSpace: "nowrap",
    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.4)",
    pointerEvents: "none",
    opacity: "0",
    visibility: "hidden",
    transition: "opacity 100ms ease, transform 100ms ease, visibility 100ms ease",
    zIndex: "100",
  },
  ".cm-floating-toolbar-btn:hover::after": {
    opacity: "1",
    visibility: "visible",
    transform: "translateX(-50%) translateY(0)",
  },
  ".cm-floating-toolbar-popover": {
    position: "absolute",
    top: "calc(100% + 6px)",
    left: "0",
    display: "flex",
    flexDirection: "column",
    gap: "1px",
    minWidth: "112px",
    padding: "4px",
    // The app's menu surface, not the editor's completion-popover surface:
    // every theme defines the surface/layout tokens, so the palette can never
    // fall back to an off-theme slab.
    backgroundColor: "var(--sat-surface-2, #201b1c)",
    border: "1px solid var(--sat-layout-border, rgba(255, 255, 255, 0.12))",
    borderRadius: "var(--sat-radius-md, 8px)",
    boxShadow: "var(--sat-shadow-md, 0 4px 12px rgba(0, 0, 0, 0.25))",
    zIndex: "101",
    pointerEvents: "auto",
    userSelect: "none",
  },
  ".cm-floating-toolbar-color-row": {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    height: "24px",
    padding: "0 6px",
    borderRadius: "var(--sat-radius-sm, 4px)",
    fontSize: "var(--sat-type-body, 13px)",
    letterSpacing: "var(--sat-type-body-tracking, 0)",
    color: "var(--sat-text-primary, #f5eaeb)",
    cursor: "pointer",
    transition: "background-color 80ms ease",
  },
  // Same step the command palette uses for its selected row.
  ".cm-floating-toolbar-color-row:hover": {
    backgroundColor: "var(--sat-surface-3, #282324)",
  },
  ".cm-floating-toolbar-color-dot": {
    width: "14px",
    height: "14px",
    borderRadius: "50%",
    flexShrink: "0",
  },
  // Only the hollow "Default" dot carries the ring, like the command menu and
  // the `==` palette; a filled dot is the color itself.
  ".cm-floating-toolbar-color-dot[data-hollow='true']": {
    boxShadow: "inset 0 0 0 1px var(--sat-layout-border, rgba(255, 255, 255, 0.2))",
  },
  ".cm-floating-toolbar-color-check": {
    marginLeft: "auto",
    color: "var(--sat-accent-fill, #dd5071)",
    fontSize: "var(--sat-type-label)",
    lineHeight: "1",
  },
  ".cm-floating-toolbar-divider": {
    width: "1px",
    height: "16px",
    backgroundColor: "var(--sat-layout-divider, rgba(255, 255, 255, 0.1))",
    margin: "0 2px",
  },
});

class FloatingToolbarPlugin implements PluginValue {
  readonly dom: HTMLDivElement;
  readonly view: EditorView;
  private isPointerDown = false;
  private onWindowMouseDown: (e: MouseEvent) => void;
  private onWindowMouseUp: (e: MouseEvent) => void;
  private onWindowContextMenu: (e: MouseEvent) => void;
  private onWindowKeyDown: (e: KeyboardEvent) => void;
  private activePopover: HTMLDivElement | null = null;
  private readonly disposables = new DisposableStore();
  constructor(view: EditorView) {
    this.view = view;
    this.dom = document.createElement("div");
    this.dom.className = "cm-floating-toolbar";
    this.dom.style.display = "none";
    this.dom.setAttribute("role", "toolbar");
    this.dom.setAttribute("aria-label", "Text formatting");

    this.createButtons();

    this.dom.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    this.onWindowMouseDown = (e: MouseEvent) => {
      if (e.button === 2) {
        // Right-click means user explicitly opened context menu -> hide floating toolbar immediately
        this.dom.style.display = "none";
        this.closePopover();
        return;
      }
      if (this.dom.contains(e.target as Node)) return;
      if (e.button === 0) {
        this.isPointerDown = true;
        this.dom.style.display = "none";
        this.closePopover();
      }
    };

    this.onWindowMouseUp = (e: MouseEvent) => {
      if (e.button === 0) {
        this.isPointerDown = false;
        if (!this.view.state.selection.main.empty) {
          this.updatePosition();
        }
      }
    };

    this.onWindowContextMenu = () => {
      this.dom.style.display = "none";
      this.closePopover();
    };

    this.onWindowKeyDown = () => {
      if (this.dom.style.display !== "none") {
        this.dom.style.display = "none";
        this.closePopover();
      }
    };

    if (typeof window !== "undefined") {
      this.disposables.addEventListener(
        window,
        "mousedown",
        this.onWindowMouseDown,
        true,
      );
      this.disposables.addEventListener(
        window,
        "mouseup",
        this.onWindowMouseUp,
        true,
      );
      this.disposables.addEventListener(
        window,
        "contextmenu",
        this.onWindowContextMenu,
        true,
      );
      this.disposables.addEventListener(
        window,
        "keydown",
        this.onWindowKeyDown,
        true,
      );
    }
    view.dom.appendChild(this.dom);
    this.updatePosition();
  }

  private createButtons(): void {
    TOOLBAR_ACTIONS.forEach((action) => {
      if (action.dividerBefore) {
        const divider = document.createElement("span");
        divider.className = "cm-floating-toolbar-divider";
        this.dom.appendChild(divider);
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cm-floating-toolbar-btn";
      btn.dataset.action = action.id;
      const tooltip = action.shortcut ? `${action.label} (${action.shortcut})` : action.label;
      btn.dataset.tooltip = tooltip;
      btn.setAttribute("aria-label", tooltip);
      btn.innerHTML = action.iconHtml;

      const activate = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();

        if (action.popover) {
          this.togglePopover(action.popover, btn);
        } else {
          this.closePopover();
          if (action.run) {
            action.run(this.view);
            this.updatePosition();
          }
        }
        this.updateButtonsState();
      };

      btn.addEventListener("mousedown", activate);

      this.dom.appendChild(btn);
    });
  }

  private togglePopover(subActions: ToolbarSubAction[], anchor: HTMLElement): void {
    if (this.activePopover) {
      this.closePopover();
      return;
    }

    const popover = document.createElement("div");
    popover.className = "cm-floating-toolbar-popover";
    // Position below the highlight button
    const anchorRect = anchor.getBoundingClientRect();
    const toolbarRect = this.dom.getBoundingClientRect();
    popover.style.left = `${anchorRect.left - toolbarRect.left}px`;
    popover.style.top = "calc(100% + 4px)";

    for (const sub of subActions) {
      const row = document.createElement("div");
      row.className = "cm-floating-toolbar-color-row";
      row.dataset.color = sub.color ?? "";
      row.dataset.tooltip = sub.label;
      row.setAttribute("role", "button");
      row.setAttribute("aria-label", sub.label);

      const dot = document.createElement("span");
      dot.className = "cm-floating-toolbar-color-dot";
      dot.dataset.hollow = sub.swatchColor ? "false" : "true";
      if (sub.swatchColor) dot.style.backgroundColor = sub.swatchColor;

      const label = document.createElement("span");
      label.textContent = sub.label;

      const check = document.createElement("span");
      check.className = "cm-floating-toolbar-color-check";
      check.textContent = "✓";
      check.hidden = true;

      row.append(dot, label, check);

      const runAction = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        sub.run(this.view);
        // Keep the palette open: trying colors is the point, and the editor
        // keeps focus (the toolbar cancels the press default).
        this.refreshPopoverState(popover);
        this.updatePosition();
        this.updateButtonsState();
      };

      row.addEventListener("mousedown", runAction);

      popover.appendChild(row);
    }

    this.dom.appendChild(popover);
    this.activePopover = popover;
    this.refreshPopoverState(popover);
  }

  /** Mark the row matching the highlight's current color. */
  private refreshPopoverState(popover: HTMLElement): void {
    const state = this.view.state;
    const sel = state.selection.main;
    const active = findHighlightNode(state, sel.from)
      ? highlightColorAt(state, sel.from)
      : null;
    popover
      .querySelectorAll<HTMLElement>(".cm-floating-toolbar-color-row")
      .forEach((row) => {
        const check = row.querySelector<HTMLElement>(
          ".cm-floating-toolbar-color-check",
        );
        if (check) check.hidden = row.dataset.color !== active;
      });
  }

  private closePopover(): void {
    if (this.activePopover) {
      this.activePopover.remove();
      this.activePopover = null;
    }
  }

  private updateButtonsState(): void {
    const state = this.view.state;
    this.dom
      .querySelectorAll<HTMLButtonElement>(".cm-floating-toolbar-btn")
      .forEach((btn) => {
        const actionId = btn.dataset.action;
        if (
          actionId === "bold" ||
          actionId === "italic" ||
          actionId === "strikethrough" ||
          actionId === "highlight" ||
          actionId === "code"
        ) {
          const active = isFormatActive(state, actionId);
          btn.dataset.active = active ? "true" : "false";
        }
      });
  }

  update(update: ViewUpdate): void {
    if (update.selectionSet || update.docChanged || update.geometryChanged) {
      if (this.isPointerDown) {
        this.dom.style.display = "none";
        this.closePopover();
        return;
      }
      const sel = update.state.selection.main;
      if (sel.empty) {
        this.dom.style.display = "none";
        this.closePopover();
        return;
      }

      // If selection changed via keyboard navigation, dismiss toolbar
      if (update.selectionSet && !this.isPointerDown) {
        const isKeyboardSelection = update.transactions.some(
          (tr) => tr.isUserEvent("select") && !tr.isUserEvent("select.pointer"),
        );
        if (isKeyboardSelection) {
          this.dom.style.display = "none";
          this.closePopover();
          return;
        }
      }

      this.view.requestMeasure({
        read: () => this.measurePosition(),
        write: (coords) => {
          if (coords) this.applyPosition(coords);
        },
      });
      this.updatePosition();
    }
  }

  private measurePosition(): { top: number; left: number } | null {
    const sel = this.view.state.selection.main;
    if (sel.empty) return null;

    let coords: { top: number; bottom: number; left: number; right: number } | null = null;
    let toCoordsBottom: number | null = null;
    try {
      const headCoords = this.view.coordsAtPos(sel.head);
      const fromCoords = this.view.coordsAtPos(sel.from);
      const toCoords = this.view.coordsAtPos(sel.to);
      coords = headCoords ?? fromCoords ?? toCoords;
      if (toCoords) toCoordsBottom = toCoords.bottom;
    } catch {
      // Headless / unmeasured test fallback
    }
    const editorRect = this.view.dom.getBoundingClientRect?.() ?? {
      top: 0,
      left: 0,
      bottom: 600,
      right: 800,
      width: 800,
      height: 600,
    };

    const targetTop = coords ? coords.top : editorRect.top + 50;
    const targetLeft = coords ? coords.left : editorRect.left + 50;

    const toolbarHeight = 36;
    let top = targetTop - editorRect.top - toolbarHeight - 8;
    let left = targetLeft - editorRect.left;

    if (top < 0 && coords) {
      const bottom = toCoordsBottom ?? coords.bottom ?? targetTop + 20;
      top = bottom - editorRect.top + 8;
    }

    return {
      top: Math.max(0, Math.round(top)),
      left: Math.max(4, Math.round(left)),
    };
  }

  private applyPosition(coords: { top: number; left: number }): void {
    this.dom.style.top = `${coords.top}px`;
    this.dom.style.left = `${coords.left}px`;
    this.dom.style.display = "inline-flex";
    this.updateButtonsState();
  }

  updatePosition(): void {
    const coords = this.measurePosition();
    if (coords) {
      this.applyPosition(coords);
    } else {
      this.dom.style.display = "none";
      this.closePopover();
    }
  }

  destroy(): void {
    this.disposables.dispose();
    this.closePopover();
    this.dom.remove();
  }
}

const floatingToolbarPlugin = ViewPlugin.fromClass(
  FloatingToolbarPlugin,
);

export const floatingToolbarExtension: Extension[] = [
  FLOATING_TOOLBAR_THEME,
  floatingToolbarPlugin,
];
