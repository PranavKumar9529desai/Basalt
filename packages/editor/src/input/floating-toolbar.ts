import type { Extension } from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";
import {
  formatBold,
  formatCode,
  formatHeading,
  formatHighlight,
  formatItalic,
  formatLink,
  formatStrikethrough,
  isFormatActive,
} from "./formatting";
/**
 * Floating Editing Toolbar on Text Selection (T3).
 *
 * Appears anchored above non-collapsed text selections in the editor,
 * offering instant Markdown formatting (bold, italic, strikethrough,
 * inline code, highlight, link, heading).
 *
 * Self-hides when selection collapses.
 * Dispatches pure CM6 transactions preserving selection bounds.
 */

export interface ToolbarAction {
  id: string;
  label: string;
  shortcut?: string;
  iconHtml: string;
  run: (view: EditorView) => boolean;
  /** Insert a divider before this action's button. */
  dividerBefore?: boolean;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? "⌘" : "Ctrl+";

export const TOOLBAR_ACTIONS: ToolbarAction[] = [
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
    run: formatHighlight,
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
export const FLOATING_TOOLBAR_THEME = EditorView.baseTheme({
  ".cm-floating-toolbar": {
    position: "absolute",
    display: "inline-flex",
    alignItems: "center",
    gap: "2px",
    padding: "3px 4px",
    backgroundColor: "var(--sat-surface-1, #1e1e24)",
    border: "1px solid var(--sat-layout-border, rgba(255, 255, 255, 0.12))",
    borderRadius: "var(--sat-layout-radius-md, 6px)",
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
    borderRadius: "var(--sat-layout-radius-sm, 4px)",
    border: "none",
    background: "transparent",
    color: "var(--sat-text-secondary, #94a3b8)",
    cursor: "pointer",
    lineHeight: "1",
    transition: "background-color 80ms ease, color 80ms ease",
  },
  ".cm-floating-toolbar-btn[data-active='true']": {
    backgroundColor: "var(--sat-surface-active, rgba(255, 255, 255, 0.15))",
    color: "var(--sat-accent-primary, #6366f1)",
  },
  ".cm-floating-toolbar-btn:hover": {
    backgroundColor: "var(--sat-surface-hover, rgba(255, 255, 255, 0.08))",
    color: "var(--sat-text-primary, #ffffff)",
  },
  ".cm-floating-toolbar-btn:active": {
    backgroundColor: "var(--sat-surface-active, rgba(255, 255, 255, 0.15))",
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
    borderRadius: "var(--sat-layout-radius-sm, 4px)",
    fontSize: "11px",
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
  ".cm-floating-toolbar-divider": {
    width: "1px",
    height: "16px",
    backgroundColor: "var(--sat-layout-divider, rgba(255, 255, 255, 0.1))",
    margin: "0 2px",
  },
});

export class FloatingToolbarPlugin implements PluginValue {
  readonly dom: HTMLDivElement;
  readonly view: EditorView;
  private isPointerDown = false;
  private onWindowMouseDown: (e: MouseEvent) => void;
  private onWindowMouseUp: (e: MouseEvent) => void;

  constructor(view: EditorView) {
    this.view = view;
    this.dom = document.createElement("div");
    this.dom.className = "cm-floating-toolbar";
    this.dom.style.display = "none";
    this.dom.setAttribute("role", "toolbar");
    this.dom.setAttribute("aria-label", "Text formatting");

    this.createButtons();

    // Prevent editor from losing focus or selection collapsing on click
    this.dom.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    this.onWindowMouseDown = (e: MouseEvent) => {
      if (this.dom.contains(e.target as Node)) return;
      if (e.button === 0) {
        this.isPointerDown = true;
        this.dom.style.display = "none";
      }
    };

    this.onWindowMouseUp = (e: MouseEvent) => {
      if (e.button === 0 || e.buttons === 0) {
        this.isPointerDown = false;
        if (!this.view.state.selection.main.empty) {
          this.updatePosition();
        }
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("mousedown", this.onWindowMouseDown, true);
      window.addEventListener("mouseup", this.onWindowMouseUp, true);
    }

    view.dom.appendChild(this.dom);
    this.updatePosition();
  }

  private createButtons(): void {
    TOOLBAR_ACTIONS.forEach((action) => {
      // Add divider before heading
      if (action.dividerBefore) {
        const divider = document.createElement("span");
        divider.className = "cm-floating-toolbar-divider";
        this.dom.appendChild(divider);
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cm-floating-toolbar-btn";
      btn.dataset.action = action.id;
      const tooltip = action.shortcut
        ? `${action.label} (${action.shortcut})`
        : action.label;
      btn.dataset.tooltip = tooltip;
      btn.setAttribute("aria-label", tooltip);
      btn.innerHTML = action.iconHtml;

      const activate = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        action.run(this.view);
        this.updatePosition();
        this.updateButtonsState();
      };

      btn.addEventListener("mousedown", activate);
      btn.addEventListener("click", activate);

      this.dom.appendChild(btn);
    });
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
        return;
      }
      const sel = update.state.selection.main;
      if (sel.empty) {
        this.dom.style.display = "none";
        return;
      }
      this.view.requestMeasure({
        read: () => null,
        write: () => this.updatePosition(),
      });
      this.updatePosition();
    }
  }

  updatePosition(): void {
    const sel = this.view.state.selection.main;
    if (sel.empty) {
      this.dom.style.display = "none";
      return;
    }

    let coords: { top: number; bottom: number; left: number; right: number } | null = null;
    let toCoordsBottom: number | null = null;
    try {
      const headCoords = this.view.coordsAtPos(sel.head);
      const fromCoords = this.view.coordsAtPos(sel.from);
      const toCoords = this.view.coordsAtPos(sel.to);
      coords = headCoords ?? fromCoords ?? toCoords;
      if (toCoords) toCoordsBottom = toCoords.bottom;
    } catch {
      // In headless/test environments coordsAtPos can throw when unmeasured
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

    // Flip below selection if overflowing above the top of the editor
    if (top < 0 && coords) {
      const bottom = toCoordsBottom ?? coords.bottom ?? targetTop + 20;
      top = bottom - editorRect.top + 8;
    }

    this.dom.style.top = `${Math.max(0, Math.round(top))}px`;
    this.dom.style.left = `${Math.max(4, Math.round(left))}px`;
    this.dom.style.display = "inline-flex";
    this.updateButtonsState();
  }

  destroy(): void {
    if (typeof window !== "undefined") {
      window.removeEventListener("mousedown", this.onWindowMouseDown, true);
      window.removeEventListener("mouseup", this.onWindowMouseUp, true);
    }
    this.dom.remove();
  }
}

export const floatingToolbarPlugin = ViewPlugin.fromClass(
  FloatingToolbarPlugin,
);

export const floatingToolbarExtension: Extension[] = [
  FLOATING_TOOLBAR_THEME,
  floatingToolbarPlugin,
];
