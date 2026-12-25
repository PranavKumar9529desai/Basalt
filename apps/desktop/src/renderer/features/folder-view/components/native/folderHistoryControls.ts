import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaMenu,
  mountVanillaTooltip,
  type VanillaControl,
  type VanillaMenu,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { label } from "@workspace/utils";
import { DisposableStore } from "@workspace/utils/pure";
import type { ViewLeafHistory } from "@workspace/app-api";

export interface FolderHistoryControlsHandle {
  readonly element: HTMLElement;
  refresh(): void;
  destroy(): void;
}

interface NavButton {
  button: VanillaControl<unknown>;
  tooltip: VanillaTooltip;
  icon: SVGSVGElement | null;
  menu: VanillaMenu;
  anchor: HTMLDivElement;
  direction: "back" | "forward";
}

/** Native back/forward history controls shared by the folder toolbar. */
export function mountFolderHistoryControls(
  leaf: ViewLeafHistory,
): FolderHistoryControlsHandle {
  const disposables = new DisposableStore();
  const root = document.createElement("div");
  root.className = "flex shrink-0 items-center gap-1";
  let destroyed = false;

  const buildEntries = (direction: "back" | "forward") => {
    const snap = leaf.getHistorySnapshot();
    const fallback = leaf.getTitle();
    if (direction === "back") {
      return snap.entries
        .slice(0, Math.max(0, snap.index))
        .map((entry, actualIndex) => ({
          actualIndex,
          title: (entry.title ?? label(entry.path ?? "")) || fallback,
          path: entry.path ?? "",
        }))
        .reverse();
    }
    return snap.entries
      .slice(snap.index + 1)
      .map((entry, idx) => ({
        actualIndex: snap.index + 1 + idx,
        title: (entry.title ?? label(entry.path ?? "")) || fallback,
        path: entry.path ?? "",
      }));
  };

  const makeButton = (direction: "back" | "forward"): NavButton => {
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
      ariaLabel: direction === "back" ? "Back" : "Forward",
      className:
        "inline-flex size-6 items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-40",
      onClick: () => {
        if (destroyed) return;
        if (direction === "back") leaf.goBack();
        else leaf.goForward();
      },
    });
    const icon = createIconSvg(
      direction === "back" ? "chevron-left" : "chevron-right",
      { size: 14 },
    );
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
        if (Number.isFinite(parsed)) leaf.goToHistory(parsed);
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
    return { button, tooltip, icon, menu, anchor, direction };
  };

  const back = makeButton("back");
  const forward = makeButton("forward");
  root.append(back.button.element, forward.button.element);

  const refresh = () => {
    if (destroyed) return;
    const snap = leaf.getHistorySnapshot();
    const canGoBack = snap.index > 0;
    const canGoForward =
      snap.index >= 0 && snap.index < snap.entries.length - 1;
    const backEntries = buildEntries("back");
    const forwardEntries = buildEntries("forward");
    const backTip = canGoBack
      ? `Back (${backEntries[0]?.title ?? "Previous note"})`
      : "Back";
    const forwardTip = canGoForward
      ? `Forward (${forwardEntries[0]?.title ?? "Next note"})`
      : "Forward";
    back.button.update({
      disabled: !canGoBack,
      className:
        "inline-flex size-6 items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] disabled:pointer-events-none disabled:opacity-40",
    });
    forward.button.update({ disabled: !canGoForward });
    back.tooltip.update({ text: backTip });
    forward.tooltip.update({ text: forwardTip });
  };
  refresh();
  return {
    element: root,
    refresh,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
      root.remove();
    },
  };
}
