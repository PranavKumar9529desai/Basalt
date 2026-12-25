import { DisposableStore } from "@workspace/utils/pure";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { IndexingSnapshotSource } from "../features/vault";
import { NoticeService } from "../shared/app/NoticeService";
import {
  mountIndexingProgressHud,
  mountNoticeStackHud,
  mountRecoveryToastHud,
  mountZoomIndicatorHud,
  type HudHandle,
  type ZoomIndicatorSource,
} from "./hudChrome";

export interface BootErrorActions {
  onReload: () => void;
  onResetLayout: () => Promise<void>;
}

export type OverlayKind =
  | "command-palette"
  | "search"
  | "quick-switcher"
  | "settings"
  | "export"
  | "template-picker"
  | "create-task"
  | "paste-as"
  | "composer"
  | "theme-picker"
  | "file-recovery"
  | "lightbox"
  | "delete-confirm"
  | "plugin-modal"
  | "plugin-prompt"
  | "plugin-notice";

export interface OverlayStackEntry {
  readonly id: string;
  readonly kind: OverlayKind;
  readonly payload?: unknown;
  /** Whether pressing Escape closes this overlay. Defaults to `true`. */
  readonly dismissible?: boolean;
  /** Optional custom close callback invoked on Escape. */
  readonly onEscape?: () => void;
}

export interface ConnectVaultHudsOptions {
  readonly vault: IndexingSnapshotSource;
  readonly onOpenRecovered: (path: string) => void;
  readonly zoomSource?: ZoomIndicatorSource;
}

/**
 * Imperative host-owned overlay layer (ADR-0149 / ADR-0151).
 *
 * Owns:
 * - the persistent vault-transition curtain (`showTransition`/`updateTransition`/`hideTransition`);
 * - the last-resort boot-failure recovery screen (`showBootError`/`hideBootError`);
 * - the `NoticeService` notice and recovery-toast state;
 * - native DOM HUDs (indexing progress, zoom indicator, recovery toast, notices);
 * - the lazy modal/picker overlay stack with focus capture/restore and LIFO Escape
 *   handling, resetting ephemeral recovery/overlay state across vault switches.
 */
export class OverlayHost {
  readonly notices = new NoticeService();

  private readonly disposables = new DisposableStore();
  private readonly listeners = new Set<() => void>();
  private readonly resetHandlers = new Set<() => void>();
  private readonly stack: OverlayStackEntry[] = [];
  private transitionEl: HTMLDivElement | null = null;
  private transitionLabelEl: HTMLSpanElement | null = null;
  private bootErrorEl: HTMLDivElement | null = null;
  private bootErrorControls: VanillaControl<VanillaButtonOptions>[] = [];
  private hudHandles: HudHandle[] = [];
  private noticeHud: HudHandle | null = null;
  private returnFocusEl: HTMLElement | null = null;
  private stopEscapeListener: (() => void) | null = null;
  private disposed = false;

  constructor(private readonly rootEl: HTMLElement | null = null) {
    if (this.rootEl) {
      this.noticeHud = mountNoticeStackHud({
        container: this.rootEl,
        notices: this.notices,
      });
    }
  }

  showTransition(message = "Changing vault…"): void {
    if (this.disposed || !this.rootEl) return;
    if (!this.transitionEl) {
      const overlay = document.createElement("div");
      overlay.setAttribute("data-basalt-transition-overlay", "");
      overlay.setAttribute("aria-live", "polite");
      overlay.setAttribute("aria-busy", "true");
      overlay.setAttribute("aria-label", "Changing vault");
      overlay.className =
        "fixed inset-0 z-[100] flex items-center justify-center bg-[var(--sat-surface-1)]/80 backdrop-blur-sm select-none pointer-events-auto transition-opacity duration-150";
      const label = document.createElement("span");
      label.className =
        "sat-type-body text-[var(--sat-text-muted)] tracking-wide";
      overlay.appendChild(label);
      this.transitionEl = overlay;
      this.transitionLabelEl = label;
    }
    if (this.transitionLabelEl) {
      this.transitionLabelEl.textContent = message;
    }
    if (!this.transitionEl.parentElement) {
      this.rootEl.appendChild(this.transitionEl);
    }
  }

  updateTransition(message: string): void {
    if (this.transitionLabelEl) {
      this.transitionLabelEl.textContent = message;
    }
  }

  hideTransition(): void {
    this.transitionEl?.remove();
  }

  get isTransitionVisible(): boolean {
    return this.transitionEl?.parentElement != null;
  }

  showBootError(error: unknown, actions: BootErrorActions): void {
    if (this.disposed || !this.rootEl) return;
    this.hideBootError();

    const container = document.createElement("div");
    container.setAttribute("data-basalt-boot-error", "");
    container.setAttribute("role", "alert");
    container.className =
      "flex h-screen w-screen flex-col items-center justify-center gap-4 bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] select-none";

    const textBlock = document.createElement("div");
    textBlock.className = "max-w-md space-y-2 text-center";

    const heading = document.createElement("h1");
    heading.className = "sat-type-title font-semibold";
    heading.textContent = "Workspace failed to load";
    textBlock.appendChild(heading);

    const detail = document.createElement("p");
    detail.className = "sat-type-compact text-[var(--sat-text-muted)] font-mono";
    detail.textContent =
      error instanceof Error ? error.message : String(error);
    textBlock.appendChild(detail);

    const resetErrorEl = document.createElement("p");
    resetErrorEl.className =
      "sat-type-compact text-[var(--sat-state-danger)] font-mono hidden";
    textBlock.appendChild(resetErrorEl);

    const buttonRow = document.createElement("div");
    buttonRow.className = "flex items-center gap-2";

    const reloadBtn = mountVanillaButton({
      type: "button",
      ariaLabel: "Reload Basalt",
      className:
        "sat-type-compact rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1.5 text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
      onClick: () => actions.onReload(),
    });
    reloadBtn.element.textContent = "Reload Basalt";

    const resetBtn = mountVanillaButton({
      type: "button",
      ariaLabel: "Reset workspace layout",
      className:
        "sat-type-compact rounded-[var(--sat-radius-md)] bg-[var(--sat-accent-fill)] px-3 py-1.5 text-[var(--sat-text-on-accent)] hover:bg-[var(--sat-accent-strong)] disabled:opacity-50",
      onClick: () => {
        resetBtn.update({ disabled: true });
        resetBtn.element.textContent = "Resetting layout…";
        resetErrorEl.classList.add("hidden");
        resetErrorEl.textContent = "";
        void actions
          .onResetLayout()
          .then(() => actions.onReload())
          .catch((cause: unknown) => {
            resetBtn.update({ disabled: false });
            resetBtn.element.textContent = "Reset workspace layout";
            resetErrorEl.textContent = `Reset failed: ${
              cause instanceof Error ? cause.message : String(cause)
            }`;
            resetErrorEl.classList.remove("hidden");
          });
      },
    });
    resetBtn.element.textContent = "Reset workspace layout";

    this.bootErrorControls = [reloadBtn, resetBtn];
    buttonRow.append(reloadBtn.element, resetBtn.element);
    container.append(textBlock, buttonRow);

    this.bootErrorEl = container;
    this.rootEl.appendChild(container);
  }

  hideBootError(): void {
    for (const control of this.bootErrorControls) {
      control.destroy();
    }
    this.bootErrorControls = [];
    this.bootErrorEl?.remove();
    this.bootErrorEl = null;
  }

  get isBootErrorVisible(): boolean {
    return this.bootErrorEl?.parentElement != null;
  }

  connectVaultHuds(options: ConnectVaultHudsOptions): void {
    if (this.disposed || !this.rootEl) return;
    this.disconnectVaultHuds();
    this.hudHandles = [
      mountIndexingProgressHud({ container: this.rootEl, vault: options.vault }),
      mountZoomIndicatorHud({
        container: this.rootEl,
        source: options.zoomSource,
      }),
      mountRecoveryToastHud({
        container: this.rootEl,
        notices: this.notices,
        onOpen: options.onOpenRecovered,
      }),
    ];
  }

  disconnectVaultHuds(): void {
    for (const handle of this.hudHandles) {
      handle.destroy();
    }
    this.hudHandles = [];
  }

  openOverlay(entry: OverlayStackEntry): void {
    if (this.disposed) return;
    const wasEmpty = this.stack.length === 0;
    const index = this.stack.findIndex((item) => item.id === entry.id);
    if (index >= 0) {
      this.stack[index] = entry;
    } else {
      if (wasEmpty && typeof document !== "undefined") {
        const active = document.activeElement;
        this.returnFocusEl =
          active instanceof HTMLElement && active !== document.body
            ? active
            : null;
      }
      this.stack.push(entry);
    }
    if (wasEmpty && this.stack.length > 0) {
      this.attachEscapeListener();
    }
    this.notify();
  }

  closeOverlay(id: string, options?: { restoreFocus?: boolean }): void {
    const index = this.stack.findIndex((item) => item.id === id);
    if (index < 0) return;
    this.stack.splice(index, 1);
    if (this.stack.length === 0) {
      this.detachEscapeListener();
      this.maybeRestoreFocus(options?.restoreFocus !== false);
    }
    this.notify();
  }

  clearOverlays(options?: { restoreFocus?: boolean }): void {
    if (this.stack.length === 0) {
      this.returnFocusEl = null;
      this.detachEscapeListener();
      return;
    }
    this.stack.length = 0;
    this.detachEscapeListener();
    this.maybeRestoreFocus(options?.restoreFocus !== false);
    this.notify();
  }

  registerResetHandler(handler: () => void): () => void {
    this.resetHandlers.add(handler);
    return () => {
      this.resetHandlers.delete(handler);
    };
  }

  /**
   * Reset all ephemeral vault-scoped overlay, notice, HUD, and recovery modal
   * state across a vault switch or close without stealing focus back to a
   * disposed vault element.
   */
  resetForVaultSwitch(): void {
    this.clearOverlays({ restoreFocus: false });
    this.notices.clearForVaultSwitch();
    for (const handler of Array.from(this.resetHandlers)) {
      handler();
    }
    for (const handle of this.hudHandles) {
      handle.reset();
    }
    this.noticeHud?.reset();
  }

  getTopOverlay(): OverlayStackEntry | null {
    return this.stack.length > 0 ? this.stack[this.stack.length - 1]! : null;
  }

  getOverlays(): readonly OverlayStackEntry[] {
    return this.stack;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private attachEscapeListener(): void {
    if (this.stopEscapeListener || typeof window === "undefined") return;
    const onKeyDown = (event: Event) => {
      const ke = event as KeyboardEvent;
      if (ke.key !== "Escape" || ke.defaultPrevented) return;
      const top = this.getTopOverlay();
      if (!top || top.dismissible === false) return;
      ke.preventDefault();
      ke.stopPropagation();
      if (top.onEscape) {
        top.onEscape();
      } else {
        this.closeOverlay(top.id);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    this.stopEscapeListener = () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }

  private detachEscapeListener(): void {
    if (!this.stopEscapeListener) return;
    this.stopEscapeListener();
    this.stopEscapeListener = null;
  }

  private maybeRestoreFocus(shouldRestore: boolean): void {
    const target = this.returnFocusEl;
    this.returnFocusEl = null;
    if (!shouldRestore || this.disposed || !target || !target.isConnected) return;
    target.focus();
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearOverlays({ restoreFocus: false });
    this.disconnectVaultHuds();
    this.noticeHud?.destroy();
    this.noticeHud = null;
    this.notices.dispose();
    this.hideBootError();
    this.hideTransition();
    this.transitionEl = null;
    this.transitionLabelEl = null;
    this.listeners.clear();
    this.resetHandlers.clear();
    this.disposables.dispose();
  }
}
