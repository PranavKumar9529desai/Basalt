/**
 * Native imperative DOM HUDs owned by `OverlayHost` (ADR-0149 / ADR-0151):
 * indexing progress toast, transient zoom indicator pill, file recovery
 * toast, and unified notice stack. Pure TypeScript over vanilla primitives,
 * `@workspace/icons`, and `@workspace/ui/lib/dom-signals`.
 */
import { createIconSvg } from "@workspace/icons";
import { basename } from "@workspace/utils/pure";
import { bindKeyedList } from "@workspace/ui/lib/dom-signals";
import {
  mountVanillaButton,
  mountVanillaProgress,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { useSettingsModalStore } from "../features/settings";
import type { IndexingSnapshotSource } from "../features/vault";
import type { NoticeEntry, NoticeService } from "../shared/app/NoticeService";

const COMPLETE_LINGER_MS = 1500;

export interface HudHandle {
  reset(): void;
  destroy(): void;
}

function createCloseIcon(): SVGSVGElement | null {
  const icon = createIconSvg("x", { size: 14, stroke: 2 });
  icon?.setAttribute("aria-hidden", "true");
  return icon;
}

export interface MountIndexingProgressHudOptions {
  readonly container: HTMLElement;
  readonly vault: IndexingSnapshotSource;
}

export function mountIndexingProgressHud({
  container,
  vault,
}: MountIndexingProgressHudOptions): HudHandle {
  let hidden = false;
  let completeVisible = false;
  let lastSettleEpoch = vault.indexingSnapshot.settleEpoch;
  let lingerTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  const root = document.createElement("output");
  root.setAttribute("aria-live", "polite");
  root.setAttribute("data-basalt-indexing-toast", "");
  root.className =
    "fixed top-4 right-4 z-50 pointer-events-auto block w-80 rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-3.5 shadow-xl select-none";

  const topRow = document.createElement("div");
  topRow.className = "flex items-start justify-between gap-2";

  const textCol = document.createElement("div");
  textCol.className = "flex flex-col";
  const titleEl = document.createElement("span");
  titleEl.className = "sat-type-compact font-semibold text-[var(--sat-text-primary)]";
  const subtitleEl = document.createElement("span");
  subtitleEl.className = "mt-0.5 sat-type-label text-[var(--sat-text-muted)] leading-tight";
  textCol.append(titleEl, subtitleEl);

  const dismissBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Dismiss",
    className:
      "inline-flex h-6 w-6 items-center justify-center rounded text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      hidden = true;
      render();
    },
  });
  const closeIcon = createCloseIcon();
  if (closeIcon) dismissBtn.element.appendChild(closeIcon);
  topRow.append(textCol, dismissBtn.element);

  const progress = mountVanillaProgress({
    ariaLabel: "Vault indexing",
    value: 0,
    min: 0,
    max: 100,
    className: "mt-2.5 flex flex-col gap-1",
  });

  const metaRow = document.createElement("div");
  metaRow.className =
    "mt-1.5 flex items-center justify-between sat-type-micro text-[var(--sat-text-muted)] font-mono";
  const countEl = document.createElement("span");
  const pctEl = document.createElement("span");
  metaRow.append(countEl, pctEl);

  root.append(topRow, progress.element, metaRow);

  const clearLinger = () => {
    if (lingerTimer !== null) {
      clearTimeout(lingerTimer);
      lingerTimer = null;
    }
  };

  const render = () => {
    if (destroyed) return;
    const snap = vault.indexingSnapshot;
    const isComplete =
      !snap.isIndexing && completeVisible && snap.settleEpoch > 0;
    if (hidden || (!snap.isIndexing && !isComplete)) {
      root.remove();
      return;
    }
    const p = snap.progress;
    const total = p?.total ?? 0;
    const indexed = p?.indexed ?? 0;
    const pct = isComplete
      ? 100
      : Math.min(100, Math.max(0, p?.percentage ?? 0));

    titleEl.textContent = isComplete ? "Indexing complete" : "Indexing vault…";
    subtitleEl.textContent = isComplete
      ? "All notes and tags are fully indexed."
      : "Some functionality may not be available until this is complete.";
    progress.update({ value: pct });
    countEl.textContent = `${indexed.toLocaleString()} / ${total.toLocaleString()} notes`;
    pctEl.textContent = `${Math.round(pct)}%`;
    if (!root.parentElement) container.appendChild(root);
  };

  const syncFromVault = () => {
    const snap = vault.indexingSnapshot;
    if (snap.isIndexing) {
      hidden = false;
    }
    if (snap.settleEpoch !== lastSettleEpoch) {
      lastSettleEpoch = snap.settleEpoch;
      hidden = false;
      clearLinger();
      if (snap.settleEpoch > 0 && snap.progress !== null) {
        completeVisible = true;
        lingerTimer = setTimeout(() => {
          lingerTimer = null;
          completeVisible = false;
          render();
        }, COMPLETE_LINGER_MS);
      } else {
        completeVisible = false;
      }
    } else if (snap.progress === null && completeVisible) {
      clearLinger();
      completeVisible = false;
    }
    render();
  };

  const unsubscribe = vault.subscribeIndexing(syncFromVault);
  syncFromVault();

  return {
    reset() {
      clearLinger();
      hidden = false;
      completeVisible = false;
      lastSettleEpoch = vault.indexingSnapshot.settleEpoch;
      root.remove();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearLinger();
      unsubscribe();
      dismissBtn.destroy();
      progress.destroy();
      root.remove();
    },
  };
}

export interface ZoomIndicatorSource {
  getZoomIndicator(): { readonly label: string | null; readonly visible: boolean };
  subscribe(listener: () => void): () => void;
  reset(): void;
}

function defaultZoomIndicatorSource(): ZoomIndicatorSource {
  return {
    getZoomIndicator: () => useSettingsModalStore.getState().zoomIndicator,
    subscribe: (listener) => useSettingsModalStore.subscribe(listener),
    reset: () =>
      useSettingsModalStore.setState({
        zoomIndicator: { label: null, visible: false },
      }),
  };
}

export function mountZoomIndicatorHud(options: {
  readonly container: HTMLElement;
  readonly source?: ZoomIndicatorSource;
}): HudHandle {
  const source = options.source ?? defaultZoomIndicatorSource();
  const root = document.createElement("output");
  root.setAttribute("aria-live", "polite");
  root.setAttribute("data-testid", "zoom-indicator-pill");
  root.className =
    "pointer-events-none fixed bottom-10 left-1/2 z-50 -translate-x-1/2 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1 sat-type-compact font-medium text-[var(--sat-text-primary)] shadow-md select-none";

  let destroyed = false;
  const render = () => {
    if (destroyed) return;
    const { label, visible } = source.getZoomIndicator();
    if (!visible || !label) {
      root.remove();
      return;
    }
    if (root.textContent !== label) root.textContent = label;
    if (!root.parentElement) options.container.appendChild(root);
  };

  const unsubscribe = source.subscribe(render);
  render();

  return {
    reset() {
      source.reset();
      root.remove();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      root.remove();
    },
  };
}

export function mountRecoveryToastHud(options: {
  readonly container: HTMLElement;
  readonly notices: NoticeService;
  readonly onOpen: (path: string) => void;
}): HudHandle {
  const root = document.createElement("output");
  root.setAttribute("aria-live", "polite");
  root.setAttribute("data-basalt-recovery-toast", "");
  root.className =
    "fixed top-4 right-4 z-50 pointer-events-auto block select-none w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-3 shadow-xl";

  const topRow = document.createElement("div");
  topRow.className = "flex items-start justify-between gap-2";
  const textCol = document.createElement("div");
  textCol.className = "flex min-w-0 flex-col";
  const headingEl = document.createElement("span");
  headingEl.className =
    "truncate sat-type-compact font-semibold text-[var(--sat-text-primary)]";
  const descEl = document.createElement("span");
  descEl.className =
    "mt-0.5 sat-type-label leading-tight text-[var(--sat-text-muted)]";
  descEl.textContent = "It is back in its original location.";
  textCol.append(headingEl, descEl);

  const dismissBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Dismiss",
    className:
      "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => options.notices.dismissRecoveryRestored(),
  });
  const closeIcon = createCloseIcon();
  if (closeIcon) dismissBtn.element.appendChild(closeIcon);
  topRow.append(textCol, dismissBtn.element);

  const actionRow = document.createElement("div");
  actionRow.className = "mt-2 flex justify-end";
  const openBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Open restored note",
    className:
      "sat-type-compact rounded-[var(--sat-radius-md)] bg-[var(--sat-accent-fill)] px-3 py-1 text-[var(--sat-text-on-accent)] hover:bg-[var(--sat-accent-strong)]",
    onClick: () => {
      const path = options.notices.recoveredPath.get();
      options.notices.dismissRecoveryRestored();
      if (path) options.onOpen(path);
    },
  });
  openBtn.element.textContent = "Open";
  actionRow.appendChild(openBtn.element);
  root.append(topRow, actionRow);

  let destroyed = false;
  const render = () => {
    if (destroyed) return;
    const path = options.notices.recoveredPath.get();
    if (!path) {
      root.remove();
      return;
    }
    headingEl.textContent = `${basename(path)} restored`;
    if (!root.parentElement) options.container.appendChild(root);
  };

  const unsubscribe = options.notices.recoveredPath.subscribe(render);
  render();

  return {
    reset() {
      options.notices.dismissRecoveryRestored();
      root.remove();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      dismissBtn.destroy();
      openBtn.destroy();
      root.remove();
    },
  };
}

interface NoticeNodeRecord {
  messageEl: HTMLSpanElement;
  descEl: HTMLSpanElement;
  dismissBtn: VanillaControl<VanillaButtonOptions>;
  actionBtn: VanillaControl<VanillaButtonOptions> | null;
  actionRow: HTMLDivElement;
}

export function mountNoticeStackHud(options: {
  readonly container: HTMLElement;
  readonly notices: NoticeService;
}): HudHandle {
  const stackEl = document.createElement("div");
  stackEl.setAttribute("data-basalt-notice-stack", "");
  stackEl.setAttribute("aria-live", "polite");
  stackEl.className =
    "pointer-events-none fixed bottom-10 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2";

  const records = new Map<Node, NoticeNodeRecord>();

  const syncNoticeNode = (
    node: Node,
    entry: NoticeEntry,
  ) => {
    const rec = records.get(node);
    if (!rec) return;
    rec.messageEl.textContent = entry.message;
    if (entry.description) {
      rec.descEl.textContent = entry.description;
      rec.descEl.hidden = false;
    } else {
      rec.descEl.textContent = "";
      rec.descEl.hidden = true;
    }
    rec.actionRow.replaceChildren();
    rec.actionBtn?.destroy();
    rec.actionBtn = null;
    if (entry.action) {
      const action = entry.action;
      const btn = mountVanillaButton({
        type: "button",
        ariaLabel: action.label,
        className:
          "sat-type-compact rounded-[var(--sat-radius-md)] bg-[var(--sat-surface-3)] px-2.5 py-1 text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-4,var(--sat-surface-3))]",
        onClick: () => {
          action.onClick();
          options.notices.dismiss(entry.id);
        },
      });
      btn.element.textContent = action.label;
      rec.actionBtn = btn;
      rec.actionRow.appendChild(btn.element);
      rec.actionRow.hidden = false;
    } else {
      rec.actionRow.hidden = true;
    }
  };

  const cleanupList = bindKeyedList(stackEl, options.notices.notices, {
    key: (entry) => entry.id,
    create: (entry) => {
      const card = document.createElement("div");
      card.setAttribute("role", "status");
      card.setAttribute("data-notice-id", entry.id);
      card.className =
        "pointer-events-auto rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-3 shadow-xl select-none";

      const topRow = document.createElement("div");
      topRow.className = "flex items-start justify-between gap-2";

      const textCol = document.createElement("div");
      textCol.className = "flex min-w-0 flex-col";
      const messageEl = document.createElement("span");
      messageEl.className =
        "sat-type-compact font-medium text-[var(--sat-text-primary)]";
      const descEl = document.createElement("span");
      descEl.className =
        "mt-0.5 sat-type-label leading-tight text-[var(--sat-text-muted)]";
      textCol.append(messageEl, descEl);

      const dismissBtn = mountVanillaButton({
        type: "button",
        ariaLabel: "Dismiss notice",
        className:
          "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
        onClick: () => options.notices.dismiss(entry.id),
      });
      const closeIcon = createCloseIcon();
  if (closeIcon) dismissBtn.element.appendChild(closeIcon);
      topRow.append(textCol, dismissBtn.element);

      const actionRow = document.createElement("div");
      actionRow.className = "mt-2 flex justify-end";
      card.append(topRow, actionRow);

      records.set(card, {
        messageEl,
        descEl,
        dismissBtn,
        actionBtn: null,
        actionRow,
      });
      syncNoticeNode(card, entry);
      return card;
    },
    update: (node, entry) => syncNoticeNode(node, entry),
    destroy: (node) => {
      const rec = records.get(node);
      if (!rec) return;
      rec.actionBtn?.destroy();
      rec.dismissBtn.destroy();
      records.delete(node);
    },
  });

  const syncVisibility = () => {
    if (options.notices.notices.get().length === 0) {
      stackEl.remove();
    } else if (!stackEl.parentElement) {
      options.container.appendChild(stackEl);
    }
  };
  const offVisibility = options.notices.notices.subscribe(syncVisibility);
  syncVisibility();

  return {
    reset() {
      options.notices.clearForVaultSwitch();
      syncVisibility();
    },
    destroy() {
      offVisibility();
      cleanupList();
      stackEl.remove();
    },
  };
}
