import { DisposableStore } from "@workspace/utils/pure";
import type { KeybindingService, ScopeKeyHandler } from "@workspace/keybindings/pure";
import type { IndexingSnapshotSource } from "../features/vault";
import { NoticeService } from "../shared/app/NoticeService";
import type { HudHandle, ZoomIndicatorSource } from "./hudChrome";
import { createOverlayKeymapScopes, type OverlayKeymapScopes } from "./overlayKeymapScopes";

interface UiSdkLayerLike {
  readonly component?: string;
  readonly parent?: UiSdkLayerLike | null;
  active?: () => boolean;
}

interface UiSdkLayersRealm {
  readonly stack?: readonly UiSdkLayerLike[];
}

/**
 * True when an open nested @ui-sdk popover/menu/select/dialog sits above the
 * active modal. Basalt Escape handlers yield so the innermost vendor layer
 * gets the key first (its document listener closes that layer, then marks the
 * event defaultPrevented).
 *
 * The vendor layer stack is read through its documented global realm symbol
 * without importing @ui-sdk (the renderer's primitive seam is packages/ui).
 * A DOM check catches open menu/listbox content and stacked dialogs as a
 * fallback for tests or partially mounted trees.
 */
export function hasOpenNestedSdkPopup(): boolean {
  const realm =
    typeof globalThis === "undefined"
      ? undefined
      : (globalThis as Record<PropertyKey, unknown>)[
          Symbol.for("ui-sdk.layers@2")
        ];
  if (realm && typeof realm === "object") {
    const stack = (realm as UiSdkLayersRealm).stack;
    if (Array.isArray(stack)) {
      const active = stack.filter((layer) =>
        typeof layer?.active === "function" ? layer.active() : true,
      );
      const top = active[active.length - 1];
      if (top) {
        const parent = top.parent ?? null;
        const parentActive =
          parent !== null &&
          (typeof parent.active === "function" ? parent.active() : true);
        if (parentActive) return true;
        if (top.component !== undefined && top.component !== "dialog") {
          return true;
        }
      }
    }
  }
  if (typeof document === "undefined") return false;
  if (
    document.querySelector(
      '[role="menu"][data-open], [role="listbox"][data-open]',
    )
  ) {
    return true;
  }
  const openDialogs = document.querySelectorAll(
    '[role="dialog"][data-open], [role="alertdialog"][data-open]',
  );
  return openDialogs.length > 1;
}

const FORWARDED_ESCAPE = Symbol("basaltForwardedEscape");

/**
 * Yield Escape to an open nested SDK popup by dispatching the dismissal on the
 * document (where the vendor layer stack listens), even when the original key
 * event was dispatched directly on `window` (tests/global shortcuts). The real
 * event is prevented so later Basalt handlers see it as consumed.
 */
export function shouldDeferEscapeToNestedSdkPopup(
  event: KeyboardEvent,
): boolean {
  if ((event as unknown as Record<symbol, unknown>)[FORWARDED_ESCAPE])
    return true;
  if (!hasOpenNestedSdkPopup()) return false;
  if (typeof document !== "undefined") {
    const forwarded = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
      composed: event.composed,
    });
    (forwarded as unknown as Record<symbol, unknown>)[FORWARDED_ESCAPE] = true;
    document.dispatchEvent(forwarded);
  }
  event.preventDefault();
  event.stopPropagation();
  return true;
}

export interface BootErrorActions {
  onReload: () => void;
  onResetLayout: () => Promise<void>;
}

export interface OverlayHostOptions {
  readonly keymap?: KeybindingService;
}

export type OverlayKind =
  | "command-palette"
  | "search"
  | "quick-switcher"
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
  /** Optional modal-scope key handlers (e.g. composer arrows/Enter). */
  readonly keys?: Readonly<Record<string, ScopeKeyHandler>>;
}

export interface ConnectVaultHudsOptions {
  readonly vault: IndexingSnapshotSource;
  readonly onOpenRecovered: (path: string) => void;
  readonly zoomSource?: ZoomIndicatorSource;
  readonly createHuds?: (container: HTMLElement) => HudHandle[];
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
  private bootErrorControls: Array<{ destroy(): void }> = [];
  private bootErrorGen = 0;
  private hudHandles: HudHandle[] = [];
  private vaultHudsGen = 0;
  private noticeHud: HudHandle | null = null;
  private noticeHudLoading = false;
  private returnFocusEl: HTMLElement | null = null;
  private stopEscapeListener: (() => void) | null = null;
  private readonly keymapScopes: OverlayKeymapScopes;
  private disposed = false;

  constructor(private readonly rootEl: HTMLElement | null = null, options: OverlayHostOptions = {}) {
    this.keymapScopes = createOverlayKeymapScopes(options.keymap);
    if (this.rootEl) {
      const ensureNoticeHud = () => {
        if (this.disposed || !this.rootEl || this.noticeHud || this.noticeHudLoading) return;
        if (this.notices.notices.get().length === 0) return;
        this.noticeHudLoading = true;
        const container = this.rootEl;
        void import("./hudChrome").then((mod) => {
          this.noticeHudLoading = false;
          if (this.disposed || this.noticeHud || !container) return;
          this.noticeHud = mod.mountNoticeStackHud({ container, notices: this.notices });
        }).catch((err: unknown) => {
          this.noticeHudLoading = false;
          console.error("[OverlayHost] failed to load notice HUD:", err);
        });
      };
      this.disposables.add(this.notices.notices.subscribe(ensureNoticeHud));
      ensureNoticeHud();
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

    container.append(textBlock, buttonRow);
    this.bootErrorEl = container;
    this.rootEl.appendChild(container);
    const gen = ++this.bootErrorGen;
    void import("@workspace/ui/components/ui/vanilla-primitive").then(({ mountVanillaButton }) => {
      if (this.disposed || this.bootErrorGen !== gen) return;
      const reloadBtn = mountVanillaButton({ type: "button", ariaLabel: "Reload Basalt", className: "sat-type-compact rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1.5 text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]", onClick: () => actions.onReload() });
      reloadBtn.element.textContent = "Reload Basalt";
      const resetBtn = mountVanillaButton({
        type: "button", ariaLabel: "Reset workspace layout",
        className: "sat-type-compact rounded-[var(--sat-radius-md)] bg-[var(--sat-accent-fill)] px-3 py-1.5 text-[var(--sat-text-on-accent)] hover:bg-[var(--sat-accent-strong)] disabled:opacity-50",
        onClick: () => {
          resetBtn.update({ disabled: true }); resetBtn.element.textContent = "Resetting layout…";
          resetErrorEl.classList.add("hidden"); resetErrorEl.textContent = "";
          void actions.onResetLayout().then(() => actions.onReload()).catch((cause: unknown) => {
            resetBtn.update({ disabled: false }); resetBtn.element.textContent = "Reset workspace layout";
            resetErrorEl.textContent = `Reset failed: ${cause instanceof Error ? cause.message : String(cause)}`;
            resetErrorEl.classList.remove("hidden");
          });
        },
      });
      resetBtn.element.textContent = "Reset workspace layout";
      this.bootErrorControls = [reloadBtn, resetBtn];
      buttonRow.append(reloadBtn.element, resetBtn.element);
    }).catch((err: unknown) => console.error("[OverlayHost] failed to load boot error actions:", err));
  }

  hideBootError(): void {
    this.bootErrorGen++;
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
    const container = this.rootEl;
    if (options.createHuds) {
      this.hudHandles = options.createHuds(container);
      return;
    }
    const gen = ++this.vaultHudsGen;
    void import("./hudChrome").then((mod) => {
      if (this.disposed || this.vaultHudsGen !== gen) return;
      this.hudHandles = [
        mod.mountIndexingProgressHud({ container, vault: options.vault }),
        mod.mountZoomIndicatorHud({ container, source: options.zoomSource }),
        mod.mountRecoveryToastHud({ container, notices: this.notices, onOpen: options.onOpenRecovered }),
      ];
    }).catch((err: unknown) => console.error("[OverlayHost] failed to load vault HUDs:", err));
  }

  disconnectVaultHuds(): void {
    this.vaultHudsGen++;
    for (const handle of this.hudHandles) {
      handle.destroy();
    }
    this.hudHandles = [];
  }

  openOverlay(entry: OverlayStackEntry): void {
    if (this.disposed) return;
    const wasEmpty = this.stack.length === 0;
    const index = this.stack.findIndex((item) => item.id === entry.id);
    if (index >= 0) this.stack[index] = entry;
    else {
      if (wasEmpty && typeof document !== "undefined") {
        const active = document.activeElement;
        this.returnFocusEl =
          active instanceof HTMLElement && active !== document.body
            ? active
            : null;
      }
      this.stack.push(entry);
    }
    this.keymapScopes.open(
      entry.id,
      entry.kind,
      (event) =>
        shouldDeferEscapeToNestedSdkPopup(event)
          ? false
          : this.handleTopOverlayEscape(),
      entry.keys,
    );
    if (wasEmpty && this.stack.length > 0) this.attachEscapeListener();
    this.notify();
  }

  closeOverlay(id: string, options?: { restoreFocus?: boolean }): void {
    const index = this.stack.findIndex((item) => item.id === id);
    if (index < 0) return;
    this.stack.splice(index, 1);
    this.keymapScopes.close(id);
    if (this.stack.length === 0) {
      this.detachEscapeListener();
      this.maybeRestoreFocus(options?.restoreFocus !== false);
    }
    this.notify();
  }

  clearOverlays(options?: { restoreFocus?: boolean }): void {
    const hadOverlays = this.stack.length > 0;
    this.keymapScopes.clear();
    if (!hadOverlays) {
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

  private handleTopOverlayEscape(): boolean {
    const top = this.getTopOverlay();
    if (!top || top.dismissible === false) return false;
    if (top.onEscape) {
      top.onEscape();
    } else {
      this.closeOverlay(top.id);
    }
    return true;
  }

  private attachEscapeListener(): void {
    if (this.stopEscapeListener || typeof window === "undefined") return;
    const onKeyDown = (event: Event) => {
      const ke = event as KeyboardEvent;
      if (ke.key !== "Escape" || ke.defaultPrevented) return;
      // Let an open nested popover/menu/select/dialog consume Escape first.
      if (shouldDeferEscapeToNestedSdkPopup(ke)) return;
      if (!this.handleTopOverlayEscape()) return;
      ke.preventDefault();
      ke.stopPropagation();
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
    this.keymapScopes.dispose();
    this.disposables.dispose();
  }
}
