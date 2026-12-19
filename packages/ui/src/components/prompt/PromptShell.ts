import { DIALOG_CONTENT_CLASS, DIALOG_OVERLAY_CLASS } from "../../lib/dialogClasses";
import { cn } from "../../lib/utils";
import {
  mountVanillaDialog,
  type VanillaDialog,
} from "../ui/vanilla-primitive";

const DRAG_THRESHOLD = 10;

interface FocusSnapshot {
  element: HTMLElement;
  selectionStart?: number | null;
  selectionEnd?: number | null;
  selectionDirection?: "forward" | "backward" | "none" | null;
}

function captureFocus(element: Element | null): FocusSnapshot | null {
  if (!(element instanceof HTMLElement) || element === document.body) {
    return null;
  }
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  ) {
    return {
      element,
      selectionStart: element.selectionStart,
      selectionEnd: element.selectionEnd,
      selectionDirection: element.selectionDirection,
    };
  }
  return { element };
}

function restoreFocus(snapshot: FocusSnapshot): void {
  if (!snapshot.element.isConnected) return;
  snapshot.element.focus({ preventScroll: true });
  if (
    (snapshot.element instanceof HTMLInputElement ||
      snapshot.element instanceof HTMLTextAreaElement) &&
    snapshot.selectionStart != null &&
    snapshot.selectionEnd != null
  ) {
    try {
      snapshot.element.setSelectionRange(
        snapshot.selectionStart,
        snapshot.selectionEnd,
        snapshot.selectionDirection ?? undefined,
      );
    } catch {
      // Some input types reject selection ranges.
    }
  }
}

export interface PromptShellOptions {
  open: boolean;
  maxWidth?: string;
  onOpenChange?: (open: boolean) => void;
}

interface DragState {
  down: boolean;
  moved: boolean;
  x: number;
  y: number;
}

export class PromptShell {
  /** Inner column that prompt surfaces mount their header/list/footer into. */
  readonly panel: HTMLDivElement;
  private readonly options: PromptShellOptions;
  private readonly dialog: VanillaDialog;
  private wasOpen: boolean;
  private previousFocus: FocusSnapshot | null = null;
  private closedFocusListener:
    | ((event: FocusEvent) => void)
    | null = null;
  private openCleanup: (() => void) | null = null;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;
  private drag: DragState = { down: false, moved: false, x: 0, y: 0 };

  constructor(options: PromptShellOptions) {
    this.options = { ...options };
    this.wasOpen = options.open;
    if (options.open) {
      this.captureFocusSnapshot();
    }
    this.panel = document.createElement("div");
    this.panel.className =
      "flex min-h-0 max-h-[inherit] w-full flex-col overflow-hidden";
    const paletteWidth = options.maxWidth ?? "sm:max-w-[700px]";
    const contentClass = cn(
      DIALOG_CONTENT_CLASS,
      cn(
        "p-0 gap-0 overflow-hidden bg-[var(--sat-surface-1)] top-[min(5rem,10vh)] translate-y-0 border border-[var(--sat-layout-border)] shadow-2xl backdrop-blur-md max-w-[80vw] max-h-[min(70vh,calc(100dvh-2rem))]",
        paletteWidth,
      ),
    );
    const overlayClass = cn(DIALOG_OVERLAY_CLASS, "palette-scrim");
    this.dialog = mountVanillaDialog({
      open: options.open,
      modal: true,
      className: contentClass,
      overlayClassName: overlayClass,
      contentAttributes: { "data-palette": "" },
      onContentChange: (content) => this.handleContentChange(content),
      onOpenChange: (next, details) => this.handleDialogOpenChange(next, details),
    });
    const content = this.dialog.content[0] ?? null;
    if (content) this.handleContentChange(content);
    if (this.wasOpen) {
      this.installOpenBehavior();
    } else {
      this.installClosedFocusCapture();
    }
  }

  private handleContentChange(content: HTMLDivElement | null): void {
    if (content) {
      if (this.panel.parentElement !== content) content.appendChild(this.panel);
    } else if (this.panel.parentElement) {
      this.panel.remove();
    }
  }

  private captureFocusSnapshot(): void {
    const current = captureFocus(document.activeElement);
    if (current) this.previousFocus = current;
  }

  private installClosedFocusCapture(): void {
    if (this.closedFocusListener) return;
    const listener = (event: FocusEvent) => {
      const next = captureFocus(event.target as Element | null);
      if (next) this.previousFocus = next;
    };
    this.closedFocusListener = listener;
    document.addEventListener("focusin", listener, true);
    if (!this.previousFocus) this.captureFocusSnapshot();
  }

  private removeClosedFocusCapture(): void {
    if (!this.closedFocusListener) return;
    document.removeEventListener("focusin", this.closedFocusListener, true);
    this.closedFocusListener = null;
  }

  private installOpenBehavior(): void {
    this.removeClosedFocusCapture();
    this.clearOpenBehavior();
    this.focusTimer = setTimeout(() => {
      this.focusTimer = null;
      const input = this.panel.querySelector<HTMLElement>(
        '[role="combobox"], input:not([type="hidden"]), textarea',
      );
      input?.focus({ preventScroll: true });
    }, 0);

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.('[data-slot="dialog-content"]')) return;
      this.drag = {
        down: true,
        moved: false,
        x: event.clientX,
        y: event.clientY,
      };
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!this.drag.down) return;
      if (
        Math.hypot(event.clientX - this.drag.x, event.clientY - this.drag.y) >
        DRAG_THRESHOLD
      ) {
        this.drag.moved = true;
      }
    };
    const onPointerUp = () => {
      this.drag.down = false;
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    this.openCleanup = () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerUp, true);
    };
  }

  private clearOpenBehavior(): void {
    if (this.focusTimer !== null) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    this.openCleanup?.();
    this.openCleanup = null;
  }

  private resetDrag(): void {
    this.drag = { down: false, moved: false, x: 0, y: 0 };
  }

  private handleDialogOpenChange(next: boolean, details: unknown): void {
    const reason =
      details && typeof details === "object" && "reason" in details
        ? (details as { reason?: string }).reason
        : undefined;
    if (!next && reason === "outside-press" && this.drag.moved) {
      this.resetDrag();
      return;
    }
    this.resetDrag();
    this.options.onOpenChange?.(next);
  }

  setOpen(open: boolean): void {
    if (open === this.wasOpen) return;
    if (open) {
      this.captureFocusSnapshot();
      this.wasOpen = true;
      this.dialog.setOpen(true);
      const content = this.dialog.content[0] ?? null;
      if (content) this.handleContentChange(content);
      this.installOpenBehavior();
      return;
    }
    this.wasOpen = false;
    this.clearOpenBehavior();
    this.dialog.setOpen(false);
    this.installClosedFocusCapture();
    const snapshot = this.previousFocus;
    this.previousFocus = null;
    if (snapshot) restoreFocus(snapshot);
  }

  destroy(): void {
    this.clearOpenBehavior();
    this.removeClosedFocusCapture();
    if (this.wasOpen) {
      const snapshot = this.previousFocus;
      this.previousFocus = null;
      if (snapshot) restoreFocus(snapshot);
      this.wasOpen = false;
    }
    this.panel.remove();
    this.dialog.destroy();
  }
}

export function createPromptShell(options: PromptShellOptions): PromptShell {
  return new PromptShell(options);
}
