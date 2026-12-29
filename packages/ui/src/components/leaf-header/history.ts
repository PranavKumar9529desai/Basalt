import { createIconSvg } from "@workspace/icons";
import { DisposableStore, label } from "@workspace/utils/pure";
import {
  mountVanillaButton,
  mountVanillaMenu,
  mountVanillaTooltip,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaMenu,
  type VanillaTooltip,
} from "../ui/vanilla-primitive";

export interface LeafHeaderHistoryEntry {
  readonly path?: string;
  readonly title?: string;
}

export interface LeafHeaderHistorySnapshot {
  readonly entries: readonly LeafHeaderHistoryEntry[];
  readonly index: number;
}

export interface LeafHeaderHistory {
  canGoBack(): boolean;
  canGoForward(): boolean;
  goBack(): boolean;
  goForward(): boolean;
  goToHistory(index: number): boolean;
  getHistorySnapshot(): LeafHeaderHistorySnapshot;
  getTitle(): string;
}

export interface LeafHeaderHistoryHandle {
  readonly element: HTMLDivElement;
  refresh(): void;
  destroy(): void;
}

const HISTORY_BUTTON_CLASS =
  "inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--sat-text-muted)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] focus-visible:bg-[var(--sat-wash-active)] focus-visible:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-40";

interface HistoryButton {
  readonly button: VanillaControl<VanillaButtonOptions>;
  readonly tooltip: VanillaTooltip;
  readonly anchor: HTMLDivElement;
  readonly direction: "back" | "forward";
}

export function mountLeafHeaderHistory(
  history: LeafHeaderHistory,
): LeafHeaderHistoryHandle {
  const disposables = new DisposableStore();
  const element = document.createElement("div");
  element.setAttribute("data-basalt-leaf-history", "");
  element.className = "flex shrink-0 items-center gap-0.5";
  let destroyed = false;

  const buildEntries = (direction: "back" | "forward") => {
    const snapshot = history.getHistorySnapshot();
    const fallback = history.getTitle();
    if (direction === "back") {
      return snapshot.entries
        .slice(0, Math.max(0, snapshot.index))
        .map((entry, actualIndex) => ({
          actualIndex,
          title: (entry.title ?? label(entry.path ?? "")) || fallback,
          path: entry.path ?? "",
        }))
        .reverse();
    }
    return snapshot.entries.slice(snapshot.index + 1).map((entry, index) => ({
      actualIndex: snapshot.index + 1 + index,
      title: (entry.title ?? label(entry.path ?? "")) || fallback,
      path: entry.path ?? "",
    }));
  };

  const makeButton = (direction: "back" | "forward"): HistoryButton => {
    const anchor = document.createElement("div");
    anchor.setAttribute("aria-hidden", "true");
    anchor.tabIndex = -1;
    anchor.style.position = "fixed";
    anchor.style.width = "0px";
    anchor.style.height = "0px";
    anchor.style.pointerEvents = "none";
    anchor.style.left = "0px";
    anchor.style.top = "0px";
    document.body.appendChild(anchor);

    const button = mountVanillaButton({
      type: "button",
      ariaLabel: direction === "back" ? "Navigate back" : "Navigate forward",
      className: HISTORY_BUTTON_CLASS,
      onClick: () => {
        if (destroyed) return;
        if (direction === "back") history.goBack();
        else history.goForward();
      },
    });
    const icon = createIconSvg(
      direction === "back" ? "arrow-left" : "arrow-right",
      { size: 14 },
    );
    icon?.setAttribute("aria-hidden", "true");
    if (icon) button.element.appendChild(icon);

    const tooltip = mountVanillaTooltip({
      triggerEl: button.element,
      text: direction === "back" ? "Back" : "Forward",
      side: "bottom",
    });

    let menu: VanillaMenu | null = null;
    menu = mountVanillaMenu({
      open: false,
      modal: "pointer",
      triggerEl: anchor,
      side: "bottom",
      align: "start",
      sideOffset: 2,
      ariaLabel: direction === "back" ? "Back history" : "Forward history",
      items: [],
      onOpenChange: (open) => menu?.setOpen(open),
      onAction: (value) => {
        menu?.setOpen(false);
        const parsed = Number.parseInt(value, 10);
        if (Number.isFinite(parsed)) history.goToHistory(parsed);
      },
    });

    disposables.addEventListener(button.element, "contextmenu", (event) => {
      if (destroyed) return;
      const entries = buildEntries(direction);
      if (entries.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = button.element.getBoundingClientRect();
      anchor.style.left = `${rect.left}px`;
      anchor.style.top = `${rect.bottom}px`;
      menu?.update({
        items: entries.map((entry) => ({
          value: String(entry.actualIndex),
          label: entry.path ? `${entry.title} — ${entry.path}` : entry.title,
        })),
      });
      menu?.setOpen(true);
    });

    disposables.add(() => {
      menu?.destroy();
      anchor.remove();
      tooltip.destroy();
      button.destroy();
    });

    return { button, tooltip, anchor, direction };
  };

  const back = makeButton("back");
  const forward = makeButton("forward");
  element.append(back.button.element, forward.button.element);

  const refresh = () => {
    if (destroyed) return;
    const snapshot = history.getHistorySnapshot();
    const canGoBack = snapshot.index > 0;
    const canGoForward =
      snapshot.index >= 0 && snapshot.index < snapshot.entries.length - 1;
    const backEntry = buildEntries("back")[0];
    const forwardEntry = buildEntries("forward")[0];
    back.button.update({ disabled: !canGoBack });
    forward.button.update({ disabled: !canGoForward });
    back.tooltip.update({
      text: canGoBack
        ? `Back (${backEntry?.title ?? "Previous note"})`
        : "Back",
    });
    forward.tooltip.update({
      text: canGoForward
        ? `Forward (${forwardEntry?.title ?? "Next note"})`
        : "Forward",
    });
  };

  refresh();

  return {
    element,
    refresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
      element.remove();
    },
  };
}
