import type { EditorView } from "@codemirror/view";
import {
  EMPTY_RAIL_SNAPSHOT,
  railControllerFor,
  type RailItem,
  type RailSnapshot,
} from "@workspace/editor";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { railRowPresentation } from "../../components/railPresentation";

export interface LeafRailHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

function tickWidthClass(depth: number): string {
  if (depth <= 1) return "w-4";
  if (depth === 2) return "w-3";
  return "w-2";
}

/**
 * Imperative margin outline rail subscribing directly to the CodeMirror rail
 * controller snapshot. Uses vanilla UI SDK buttons so jumping stays React-free
 * and agent-legible.
 */
export function mountLeafRail(view: EditorView): LeafRailHandle {
  const controller = railControllerFor(view);
  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", "Note outline");
  nav.className =
    "group/outline pointer-events-auto absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-end xl:flex";

  const ticks = document.createElement("div");
  ticks.setAttribute("aria-hidden", "true");
  ticks.className =
    "flex flex-col items-end justify-between overflow-hidden px-1.5 py-2 transition-opacity duration-150 group-hover/outline:opacity-0 group-focus-within/outline:opacity-0";

  const card = document.createElement("div");
  card.className =
    "pointer-events-none absolute right-0 top-1/2 flex max-h-[56vh] w-52 -translate-y-1/2 scale-[0.98] flex-col gap-0.5 overflow-y-auto rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1.5 opacity-0 shadow-[var(--sat-shadow-lg)] transition-all duration-150 group-hover/outline:pointer-events-auto group-hover/outline:scale-100 group-hover/outline:opacity-100 group-focus-within/outline:pointer-events-auto group-focus-within/outline:scale-100 group-focus-within/outline:opacity-100 basalt-slim-scroll";

  nav.append(ticks, card);

  let buttons: Array<VanillaControl<VanillaButtonOptions>> = [];
  let lastSnapshot: RailSnapshot | null = null;
  let destroyed = false;
  let hovered = false;
  let focused = false;
  let cardDirty = false;
  let cardTask: { cancel(): void } | null = null;

  const destroyButtons = (): void => {
    for (const button of buttons) button.destroy();
    buttons = [];
  };

  const cancelCardTask = (): void => {
    if (!cardTask) return;
    cardTask.cancel();
    cardTask = null;
  };

  const buildCard = (snapshot: RailSnapshot): void => {
    cancelCardTask();
    cardDirty = false;
    destroyButtons();
    const rowNodes: HTMLElement[] = [];
    for (const item of snapshot.items) {
      const active = snapshot.activeItemId === item.id;
      const button = mountVanillaButton({
        type: "button",
        className: `inline-flex h-6 shrink-0 items-center ${railRowPresentation(active).className}`,
        attributes: active ? { "data-rail-active": "true" } : undefined,
        onClick: () => {
          controller?.activate(item);
        },
      });
      button.element.style.paddingLeft = `${8 + Math.max(0, Math.min(item.depth, 6) - 1) * 10}px`;
      const label = document.createElement("span");
      label.className = "truncate";
      label.textContent = item.label;
      button.element.append(label);
      buttons.push(button);
      rowNodes.push(button.element);
    }
    card.replaceChildren(...rowNodes);
  };

  const scheduleCard = (): void => {
    if (cardTask) return;
    const run = () => {
      cardTask = null;
      if (destroyed || !cardDirty || !lastSnapshot) return;
      buildCard(lastSnapshot);
    };
    if (typeof requestIdleCallback === "function") {
      const handle = requestIdleCallback(run, { timeout: 200 });
      cardTask = { cancel: () => cancelIdleCallback(handle) };
    } else {
      const handle = setTimeout(run, 0);
      cardTask = { cancel: () => clearTimeout(handle) };
    }
  };

  const ensureCard = (): void => {
    if (!cardDirty || !lastSnapshot) return;
    buildCard(lastSnapshot);
  };

  const render = (snapshot: RailSnapshot): void => {
    if (destroyed || snapshot === lastSnapshot) return;
    lastSnapshot = snapshot;
    const items = snapshot.items;
    if (items.length < 2) {
      cancelCardTask();
      cardDirty = false;
      destroyButtons();
      ticks.replaceChildren();
      card.replaceChildren();
      nav.hidden = true;
      return;
    }

    nav.hidden = false;
    ticks.style.height = `min(${items.length * 8 + 10}px, 56vh)`;
    ticks.style.maxHeight = "56vh";

    const tickNodes: HTMLSpanElement[] = items.map((item: RailItem) => {
      const span = document.createElement("span");
      span.className = `${tickWidthClass(item.depth)} h-[2px] shrink-0 rounded-full bg-[var(--sat-text-faint)] opacity-45`;
      return span;
    });
    ticks.replaceChildren(...tickNodes);

    cancelCardTask();
    destroyButtons();
    card.replaceChildren();
    cardDirty = true;
    if (hovered || focused) buildCard(snapshot);
    else scheduleCard();
  };

  const onPointerEnter = (): void => {
    hovered = true;
    ensureCard();
  };
  const onPointerLeave = (): void => {
    hovered = false;
  };
  const onFocusIn = (): void => {
    focused = true;
    ensureCard();
  };
  const onFocusOut = (event: FocusEvent): void => {
    focused = nav.contains(event.relatedTarget as Node | null);
  };
  nav.addEventListener("pointerenter", onPointerEnter);
  nav.addEventListener("pointerleave", onPointerLeave);
  nav.addEventListener("focusin", onFocusIn);
  nav.addEventListener("focusout", onFocusOut);

  render(controller?.getSnapshot() ?? EMPTY_RAIL_SNAPSHOT);
  const unsubscribe = controller?.subscribe(() => {
    render(controller.getSnapshot());
  });

  return {
    element: nav,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      unsubscribe?.();
      cancelCardTask();
      nav.removeEventListener("pointerenter", onPointerEnter);
      nav.removeEventListener("pointerleave", onPointerLeave);
      nav.removeEventListener("focusin", onFocusIn);
      nav.removeEventListener("focusout", onFocusOut);
      destroyButtons();
      nav.remove();
    },
  };
}
