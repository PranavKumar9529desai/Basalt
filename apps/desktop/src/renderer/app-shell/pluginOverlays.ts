/**
 * Native imperative plugin modal, prompt, and notice presenter backed by
 * `OverlayHost` and `NoticeService` (ADR-0149 / ADR-0151). Pure TypeScript
 * over `@workspace/ui/components/ui/vanilla-primitive` with zero React or
 * Zustand dependencies.
 */
import type { KeybindingService } from "@workspace/keybindings/pure";
import { mountVanillaButton, mountVanillaDialog, mountVanillaInput, type VanillaButtonOptions, type VanillaControl, type VanillaDialog, type VanillaInputOptions } from "@workspace/ui/components/ui/vanilla-primitive";
import type { DisposableStore } from "@workspace/utils/pure";
import type { PluginModalPayload, PluginNoticePayload, PluginPromptPayload } from "../features/plugins/types";
import type { Workspace } from "../features/workspace";
import type { App } from "../shared/app";
import type { ContributionHost } from "../shared/services/ContributionHost";
import { startPluginBridge } from "../shared/session/pluginBridge";
import { startPluginExtensionSync } from "../shared/session/pluginExtensionSync";
import { OverlayHost } from "./overlayHost";
import { ViewHost } from "./viewHost";

const DEFAULT_NOTICE_TIMEOUT_MS = 3000;
/** Mirrors backend `PROMPT_TIMEOUT` (120 s) in `ports/prompt.rs`. */
const DEFAULT_PROMPT_TIMEOUT_MS = 120_000;

export interface PluginUiNoticeInput extends PluginNoticePayload {
  readonly pluginId?: string;
}

export interface PluginUiModalInput extends PluginModalPayload {
  readonly pluginId?: string;
}

export interface PluginUiPromptInput extends PluginPromptPayload {
  readonly pluginId?: string;
}

export interface PluginUiHost {
  showNotice(payload: PluginUiNoticeInput): string;
  dismissNotices(pluginId?: string): void;
  showModal(payload: PluginUiModalInput): void;
  closeModal(pluginId?: string): void;
  showPrompt(payload: PluginUiPromptInput): void;
  closePrompt(pluginId?: string): void;
  reset(): void;
}

export interface PluginOverlayControllerOptions {
  readonly resolvePrompt?: (promptId: number, value: string | null) => Promise<void>;
  readonly promptTimeoutMs?: number;
  readonly container?: HTMLElement;
}

export interface PluginOverlayController extends PluginUiHost {
  readonly activeModal: PluginUiModalInput | null;
  readonly pendingPrompt: PluginUiPromptInput | null;
  resolvePrompt(promptId: number, value: string | null): Promise<void>;
  dispose(): void;
}

interface ActiveModalRecord {
  readonly payload: PluginUiModalInput;
  readonly dialog: VanillaDialog | null;
  readonly controls: VanillaControl<VanillaButtonOptions>[];
}

interface ActivePromptRecord {
  readonly payload: PluginUiPromptInput;
  readonly dialog: VanillaDialog | null;
  readonly input: VanillaControl<VanillaInputOptions> | null;
  readonly buttons: VanillaControl<VanillaButtonOptions>[];
  timer: ReturnType<typeof setTimeout> | null;
  value: string;
}

const DIALOG_OVERLAY_CLASS =
  "fixed inset-0 z-50 bg-[var(--sat-overlay-scrim)] backdrop-blur-[1px]";
const DIALOG_CONTENT_CLASS =
  "fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-4 text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-lg)] focus:outline-none";

function isPluginOverlayActive(host: OverlayHost, id: string): boolean {
  return host.getOverlays().some((entry) => entry.id === id);
}

function sendPromptResult(
  resolveFn: ((promptId: number, value: string | null) => Promise<void>) | undefined,
  promptId: number,
  value: string | null,
): void {
  if (!resolveFn) return;
  void resolveFn(promptId, value).catch((err: unknown) => {
    console.error("[plugins] pluginPromptResult error:", err);
  });
}

/**
 * Create a vault-scoped controller bridging plugin notice/modal/prompt IPC
 * onto the host-owned `OverlayHost` and `NoticeService`.
 *
 * Watches `OverlayHost` so a vault switch (`resetForVaultSwitch`) immediately
 * destroys open vanilla dialogs, clears prompt timers, and cancels any
 * blocked guest prompt so no stale UI or hanging guest call survives.
 */
export function createPluginOverlayController(
  overlayHost: OverlayHost,
  options: PluginOverlayControllerOptions = {},
): PluginOverlayController {
  const promptTimeoutMs = options.promptTimeoutMs ?? DEFAULT_PROMPT_TIMEOUT_MS;
  let activeModal: ActiveModalRecord | null = null;
  let activePrompt: ActivePromptRecord | null = null;
  let closingModal = false;
  let closingPrompt = false;
  let disposed = false;

  const canMountDom = () =>
    typeof document !== "undefined" && typeof document.createElement === "function";

  const teardownModalDom = (record: ActiveModalRecord) => {
    for (const control of record.controls) control.destroy();
    record.dialog?.destroy();
  };

  const teardownPromptDom = (record: ActivePromptRecord) => {
    if (record.timer !== null) {
      clearTimeout(record.timer);
      record.timer = null;
    }
    for (const button of record.buttons) button.destroy();
    record.input?.destroy();
    record.dialog?.destroy();
  };

  const closeModalInternal = (
    pluginId: string | undefined,
    closeOverlayEntry: boolean,
  ) => {
    if (closingModal || !activeModal) return;
    if (
      pluginId !== undefined &&
      activeModal.payload.pluginId !== undefined &&
      activeModal.payload.pluginId !== pluginId
    ) {
      return;
    }
    closingModal = true;
    const record = activeModal;
    activeModal = null;
    try {
      teardownModalDom(record);
      if (closeOverlayEntry) overlayHost.closeOverlay("plugin-modal");
    } finally {
      closingModal = false;
    }
  };

  const cancelPromptRecord = (
    record: ActivePromptRecord,
    closeOverlayEntry: boolean,
    notifyGuest: boolean,
  ) => {
    if (activePrompt !== record) return;
    closingPrompt = true;
    activePrompt = null;
    try {
      teardownPromptDom(record);
      if (closeOverlayEntry) overlayHost.closeOverlay("plugin-prompt");
    } finally {
      closingPrompt = false;
    }
    if (notifyGuest) {
      sendPromptResult(options.resolvePrompt, record.payload.id, null);
    }
  };

  const unsubscribeOverlay = overlayHost.subscribe(() => {
    if (activeModal && !closingModal && !isPluginOverlayActive(overlayHost, "plugin-modal")) {
      closeModalInternal(undefined, false);
    }
    if (activePrompt && !closingPrompt && !isPluginOverlayActive(overlayHost, "plugin-prompt")) {
      cancelPromptRecord(activePrompt, false, true);
    }
  });

  const showNotice = (payload: PluginUiNoticeInput): string => {
    if (disposed) return "";
    const existing = overlayHost.notices.notices
      .get()
      .find(
        (entry) =>
          entry.source === "plugin" && entry.message === payload.message,
      );
    if (existing) return existing.id;
    return overlayHost.notices.show({
      message: payload.message,
      timeoutMs: payload.timeoutMs ?? DEFAULT_NOTICE_TIMEOUT_MS,
      scope: "vault",
      source: "plugin",
      ...(payload.pluginId !== undefined ? { pluginId: payload.pluginId } : {}),
    });
  };

  const dismissNotices = (pluginId?: string): void => {
    const entries = overlayHost.notices.notices.get();
    for (const entry of entries) {
      if (entry.source !== "plugin") continue;
      if (pluginId !== undefined && entry.pluginId !== pluginId) continue;
      overlayHost.notices.dismiss(entry.id);
    }
  };

  const showModal = (payload: PluginUiModalInput): void => {
    if (disposed) return;
    if (activeModal) closeModalInternal(undefined, false);

    let dialog: VanillaDialog | null = null;
    const controls: VanillaControl<VanillaButtonOptions>[] = [];

    if (canMountDom()) {
      const okBtn = mountVanillaButton({
        type: "button",
        ariaLabel: "OK",
        className:
          "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] bg-[var(--sat-accent-fill)] px-3 sat-type-compact font-medium text-[var(--sat-text-on-accent)] hover:bg-[var(--sat-accent-strong)]",
        onClick: () => closeModalInternal(undefined, true),
      });
      okBtn.element.textContent = "OK";
      controls.push(okBtn);

      dialog = mountVanillaDialog({
        id: "plugin-modal-dialog",
        open: true,
        modal: true,
        container: options.container,
        className: DIALOG_CONTENT_CLASS,
        overlayClassName: DIALOG_OVERLAY_CLASS,
        contentAttributes: {
          "data-basalt-plugin-modal": "",
          ...(payload.pluginId ? { "data-plugin-id": payload.pluginId } : {}),
        },
        onOpenChange: (open) => {
          if (!open) closeModalInternal(undefined, true);
        },
        onContentChange: (content) => {
          if (!content) return;
          const heading = document.createElement("h2");
          heading.className = "sat-type-title font-semibold text-[var(--sat-text-primary)]";
          heading.textContent = payload.title;

          const body = document.createElement("div");
          body.className =
            "py-2 sat-type-compact text-[var(--sat-text-secondary)] whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto";
          body.textContent = payload.body;

          const footer = document.createElement("div");
          footer.className = "mt-4 flex justify-end gap-2";
          footer.appendChild(okBtn.element);

          content.replaceChildren(heading, body, footer);
        },
      });
    }

    activeModal = { payload, dialog, controls };
    overlayHost.openOverlay({
      id: "plugin-modal",
      kind: "plugin-modal",
      payload,
      onEscape: () => closeModalInternal(undefined, true),
    });
  };

  const resolvePrompt = async (
    promptId: number,
    value: string | null,
  ): Promise<void> => {
    if (activePrompt?.payload.id === promptId) {
      cancelPromptRecord(activePrompt, true, false);
    }
    try {
      await options.resolvePrompt?.(promptId, value);
    } catch (err) {
      console.error("[plugins] pluginPromptResult error:", err);
    }
  };

  const showPrompt = (payload: PluginUiPromptInput): void => {
    if (disposed) return;
    if (activePrompt) {
      cancelPromptRecord(activePrompt, false, true);
    }

    let dialog: VanillaDialog | null = null;
    let input: VanillaControl<VanillaInputOptions> | null = null;
    const buttons: VanillaControl<VanillaButtonOptions>[] = [];

    const record: ActivePromptRecord = {
      payload,
      dialog: null,
      input: null,
      buttons,
      timer: null,
      value: "",
    };

    if (canMountDom()) {
      const cancelBtn = mountVanillaButton({
        type: "button",
        ariaLabel: "Cancel",
        className:
          "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] px-3 sat-type-compact font-medium text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
        onClick: () => {
          void resolvePrompt(payload.id, null);
        },
      });
      cancelBtn.element.textContent = "Cancel";

      const okBtn = mountVanillaButton({
        type: "submit",
        ariaLabel: "OK",
        disabled: true,
        className:
          "inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] bg-[var(--sat-accent-fill)] px-3 sat-type-compact font-medium text-[var(--sat-text-on-accent)] hover:bg-[var(--sat-accent-strong)] disabled:opacity-40 disabled:pointer-events-none",
      });
      okBtn.element.textContent = "OK";
      buttons.push(cancelBtn, okBtn);

      input = mountVanillaInput({
        ariaLabel: payload.title || "Plugin prompt",
        defaultValue: "",
        className:
          "w-full rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-3 py-1.5 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--sat-control-focus-ring)]",
        attributes: payload.placeholder
          ? { placeholder: payload.placeholder }
          : undefined,
        onValueChange: (nextValue) => {
          record.value = nextValue;
          okBtn.update({ disabled: nextValue.trim().length === 0 });
        },
      });
      input.element.addEventListener("input", () => {
        const nextValue = (input!.element as HTMLInputElement).value;
        record.value = nextValue;
        okBtn.update({ disabled: nextValue.trim().length === 0 });
      });

      const form = document.createElement("form");
      form.className = "py-2";
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (record.value.trim().length === 0) return;
        void resolvePrompt(payload.id, record.value);
      });

      const footer = document.createElement("div");
      footer.className = "mt-4 flex justify-end gap-2";
      footer.append(cancelBtn.element, okBtn.element);
      form.append(input.element, footer);

      dialog = mountVanillaDialog({
        id: "plugin-prompt-dialog",
        open: true,
        modal: true,
        container: options.container,
        className: DIALOG_CONTENT_CLASS,
        overlayClassName: DIALOG_OVERLAY_CLASS,
        contentAttributes: {
          "data-basalt-plugin-prompt": "",
          ...(payload.pluginId ? { "data-plugin-id": payload.pluginId } : {}),
        },
        onOpenChange: (open) => {
          if (!open) void resolvePrompt(payload.id, null);
        },
        onContentChange: (content) => {
          if (!content) return;
          const heading = document.createElement("h2");
          heading.className = "sat-type-title font-semibold text-[var(--sat-text-primary)]";
          heading.textContent = payload.title;
          content.replaceChildren(heading, form);
          (input?.element as HTMLElement | undefined)?.focus?.();
        },
      });
    }

    const mutableRecord = record as {
      dialog: VanillaDialog | null;
      input: VanillaControl<VanillaInputOptions> | null;
    };
    mutableRecord.dialog = dialog;
    mutableRecord.input = input;

    if (promptTimeoutMs > 0) {
      record.timer = setTimeout(() => {
        record.timer = null;
        void resolvePrompt(payload.id, null);
      }, promptTimeoutMs);
    }

    activePrompt = record;
    overlayHost.openOverlay({
      id: "plugin-prompt",
      kind: "plugin-prompt",
      payload,
      onEscape: () => {
        void resolvePrompt(payload.id, null);
      },
    });
  };

  const closePrompt = (pluginId?: string): void => {
    if (!activePrompt) return;
    if (
      pluginId !== undefined &&
      activePrompt.payload.pluginId !== undefined &&
      activePrompt.payload.pluginId !== pluginId
    ) {
      return;
    }
    cancelPromptRecord(activePrompt, true, true);
  };

  const reset = (): void => {
    closeModalInternal(undefined, true);
    if (activePrompt) cancelPromptRecord(activePrompt, true, true);
    dismissNotices();
  };

  return {
    get activeModal() {
      return activeModal?.payload ?? null;
    },
    get pendingPrompt() {
      return activePrompt?.payload ?? null;
    },
    showNotice,
    dismissNotices,
    showModal,
    closeModal: (pluginId) => closeModalInternal(pluginId, true),
    showPrompt,
    closePrompt,
    resolvePrompt,
    reset,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubscribeOverlay();
      closeModalInternal(undefined, true);
      if (activePrompt) cancelPromptRecord(activePrompt, true, false);
      dismissNotices();
    },
  };
}

/**
 * Attach native `ViewHost`, `OverlayHost`-backed plugin UI controller,
 * extension sync, and `startPluginBridge` to a vault runtime's disposal scope.
 */
export function attachVaultPluginHosts(params: {
  readonly app: App;
  readonly workspace: Workspace;
  readonly contributions: ContributionHost;
  readonly overlayHost?: OverlayHost;
  readonly keymap?: KeybindingService;
  readonly disposables: DisposableStore;
}): { readonly overlayHost: OverlayHost; readonly pluginUi: PluginOverlayController } {
  const { app, workspace, contributions, disposables } = params;
  const ownsOverlayHost = params.overlayHost === undefined;
  const overlayHost =
    params.overlayHost ??
    new OverlayHost(
      null,
      params.keymap === undefined ? {} : { keymap: params.keymap },
    );
  const pluginUi = createPluginOverlayController(overlayHost, {
    resolvePrompt: (promptId, value) => app.plugins.promptResult(promptId, value),
  });
  const viewHost = new ViewHost({ app, workspace, shouldManage: (t) => app.views.isNative(t) });
  disposables.add(() => {
    viewHost.dispose();
    pluginUi.dispose();
    if (ownsOverlayHost) overlayHost.dispose();
  });
  disposables.add(
    startPluginExtensionSync(app.views, async (extensions) => {
      const outcome = await app.directTransport.send("set_plugin_leaf_extensions", { extensions });
      if (!outcome.ok) throw new Error(outcome.error.message);
    }),
  );
  disposables.add(startPluginBridge(app, contributions, { workspace, views: app.views, uiHost: pluginUi }));
  return { overlayHost, pluginUi };
}
