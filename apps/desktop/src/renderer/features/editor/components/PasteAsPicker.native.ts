import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaPopover,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";

import { getEditorControllerRegistry } from "../lib/registry";
import {
  choosePasteAs,
  dismissPasteAsPicker,
  dismissPasteWarning,
  getPasteOutcome,
  getPendingPasteAs,
  pasteChooserOptions,
  pasteProvenanceLabel,
  subscribePasteAsPicker,
  visiblePasteWarnings,
} from "../lib/pasteAsPicker";

export interface PasteAsPickerOptions {
  showProvenance?: boolean;
}

export interface PasteAsPickerHandle {
  update(next: Partial<PasteAsPickerOptions>): void;
  destroy(): void;
}

/**
 * The paste point, read at render: the active pane's cursor is where the last
 * paste landed. `null` when no editor is mounted (then nothing is shown).
 */
function livePastePoint(): { x: number; y: number } | null {
  let focused: { x: number; y: number } | null = null;
  let fallback: { x: number; y: number } | null = null;
  getEditorControllerRegistry()?.forEach((controller) => {
    const view = controller.getView();
    if (!view) return;
    const rect = view.coordsAtPos(view.state.selection.main.head);
    if (!rect) return;
    const point = { x: rect.left, y: rect.bottom + 4 };
    if (view.hasFocus) focused ??= point;
    else fallback ??= point;
  });
  return focused ?? fallback;
}

const POPOVER_CLASS =
  "z-50 min-w-[180px] rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none";

const MENU_ITEM_CLASS =
  "flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 py-1.5 text-left sat-type-compact text-[var(--sat-text-secondary)] outline-hidden hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]";

/**
 * Native paste-as chooser and warning surface (ADR-0151): anchored popover
 * with provenance, paste-lane options, revert action, and inline warning
 * dismissals. One global instance follows the paste point.
 */
export function mountPasteAsPicker(
  initial: PasteAsPickerOptions = {},
): PasteAsPickerHandle {
  let current: PasteAsPickerOptions = { ...initial };
  let destroyed = false;
  let popover: VanillaPopover | null = null;
  let triggerEl: HTMLDivElement | null = null;
  let contentEl: HTMLDivElement | null = null;
  let disposables: Array<() => void> = [];
  let contentControls: Array<VanillaControl<VanillaButtonOptions>> = [];

  const destroyContentControls = (): void => {
    for (const control of contentControls) control.destroy();
    contentControls = [];
  };

  const teardown = (): void => {
    for (const dispose of disposables) dispose();
    disposables = [];
    destroyContentControls();
    popover?.destroy();
    popover = null;
    triggerEl?.remove();
    triggerEl = null;
    contentEl = null;
  };

  const dismissWarnings = (): void => {
    for (const warning of visiblePasteWarnings()) {
      dismissPasteWarning(warning.id);
    }
  };

  const dismissAll = (): void => {
    if (getPendingPasteAs()) {
      dismissPasteAsPicker();
      return;
    }
    dismissWarnings();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    if (!getPendingPasteAs() && visiblePasteWarnings().length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    dismissAll();
  };

  const onPointerDown = (event: Event): void => {
    const target = event.target;
    if (contentEl && target instanceof Node && contentEl.contains(target)) {
      return;
    }
    if (
      !getPendingPasteAs() &&
      visiblePasteWarnings().length === 0
    ) {
      return;
    }
    dismissAll();
  };

  const buildWarnings = (host: HTMLElement): void => {
    const warnings = visiblePasteWarnings();
    if (warnings.length === 0) return;
    const list = document.createElement("div");
    list.className = "flex flex-col gap-1 px-1.5 py-1";
    for (const warning of warnings) {
      const line = document.createElement("output");
      line.setAttribute("role", "status");
      line.className =
        "flex items-start gap-1 sat-type-compact text-[var(--sat-text-muted)]";
      const text = document.createElement("span");
      text.className = "min-w-0 flex-1";
      text.textContent = warning.text;
      const dismiss = mountVanillaButton({
        type: "button",
        ariaLabel: "Dismiss paste warning",
        className:
          "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[min(var(--radius-md),10px)] border-0 bg-transparent p-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
        onClick: () => dismissPasteWarning(warning.id),
      });
      const icon = createIconSvg("x", { size: 12 });
      if (icon) dismiss.element.appendChild(icon);
      contentControls.push(dismiss);
      line.append(text, dismiss.element);
      list.appendChild(line);
    }
    host.appendChild(list);
  };

  const buildContent = (content: HTMLDivElement): void => {
    destroyContentControls();
    content.replaceChildren();
    const pending = getPendingPasteAs();
    const outcome = getPasteOutcome();
    const provenance =
      current.showProvenance === false
        ? null
        : pasteProvenanceLabel(outcome?.sourceUrl);
    if (!pending) {
      buildWarnings(content);
      return;
    }
    if (provenance) {
      const note = document.createElement("div");
      note.setAttribute("role", "note");
      note.className =
        "px-1.5 py-1 sat-type-compact text-[var(--sat-text-muted)]";
      note.textContent = provenance;
      content.appendChild(note);
    }
    const options = pasteChooserOptions(pending.request, outcome);
    for (const option of options) {
      const item = mountVanillaButton({
        type: "button",
        className: MENU_ITEM_CLASS,
        attributes: { role: "menuitem" },
        onClick: () => choosePasteAs(option.id),
      });
      const label = document.createElement("span");
      label.textContent = option.label;
      item.element.appendChild(label);
      if (option.isDefault) {
        const badge = document.createElement("span");
        badge.className = "ml-auto text-[var(--sat-text-secondary)]";
        badge.textContent = "default";
        item.element.appendChild(badge);
      }
      contentControls.push(item);
      content.appendChild(item.element);
    }
    const separator = document.createElement("div");
    separator.setAttribute("role", "separator");
    separator.className = "-mx-1 my-1 h-px bg-[var(--sat-layout-border)]";
    content.appendChild(separator);
    const revert = mountVanillaButton({
      type: "button",
      className: MENU_ITEM_CLASS,
      attributes: { role: "menuitem" },
      onClick: () => dismissPasteAsPicker(),
    });
    revert.element.textContent = "Revert to default paste";
    contentControls.push(revert);
    content.appendChild(revert.element);
    buildWarnings(content);
  };

  const render = (): void => {
    if (destroyed) return;
    const pending = getPendingPasteAs();
    const warnings = visiblePasteWarnings();
    const point = pending?.request.anchor ?? livePastePoint();
    if (!point || (!pending && warnings.length === 0)) {
      teardown();
      return;
    }
    teardown();

    triggerEl = document.createElement("div");
    triggerEl.style.position = "fixed";
    triggerEl.style.left = `${point.x}px`;
    triggerEl.style.top = `${point.y}px`;
    triggerEl.style.width = "0";
    triggerEl.style.height = "0";
    triggerEl.style.pointerEvents = "none";
    triggerEl.setAttribute("aria-hidden", "true");
    document.body.appendChild(triggerEl);

    popover = mountVanillaPopover({
      open: true,
      triggerEl,
      modal: false,
      dismissible: false,
      initialFocus: "none",
      finalFocus: "none",
      side: "bottom",
      align: "start",
      sideOffset: 4,
      className: POPOVER_CLASS,
      contentAttributes: {
        role: "menu",
        "aria-label": pending ? "Paste as" : "Paste warnings",
      },
      onContentChange: (content) => {
        contentEl = content;
        if (content) buildContent(content);
      },
    });

    disposables.push(() => {
      document.removeEventListener("pointerdown", onPointerDown, true);
    });
    disposables.push(() => {
      window.removeEventListener("keydown", onKeyDown, true);
    });
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
  };

  const unsubscribe = subscribePasteAsPicker(render);
  render();

  return {
    update(next) {
      if (destroyed) return;
      current = { ...current, ...next };
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      teardown();
    },
  };
}
