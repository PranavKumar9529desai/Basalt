/**
 * Native imperative DOM leaf header title with folder breadcrumbs and inline
 * F2/click rename input (ADR-0151). Built over `mountVanillaButton`,
 * `mountVanillaInput`, and `mountVanillaTooltip` with zero React imports.
 */
import { isMarkdownPath } from "@workspace/utils/pure";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaTooltip,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaInputOptions,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { RenameResult, ViewTabInfo } from "@workspace/app-api";
import { getVaultPresentation } from "../app/vaultPresentation";
import { resolveActiveController } from "../actions/activeEditor";

export interface LeafHeaderBreadcrumb {
  name: string;
  path: string;
}

export interface MountLeafHeaderTitleOptions {
  readonly tab: ViewTabInfo;
  readonly breadcrumbs?: readonly LeafHeaderBreadcrumb[];
  readonly nameStem: string;
  readonly displayTitle: string;
  readonly canEdit: boolean;
  readonly renameNote?: (
    info: { id: string; path: string },
    next: string,
  ) => Promise<RenameResult>;
  readonly onRevealFolder?: (relPath: string) => void;
  readonly onConsumeRenameOnOpen?: (tabId: string) => void;
}

export interface LeafHeaderTitleHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<MountLeafHeaderTitleOptions>): void;
  destroy(): void;
}

export function mountLeafHeaderTitle(
  options: MountLeafHeaderTitleOptions,
): LeafHeaderTitleHandle {
  let current: MountLeafHeaderTitleOptions = { ...options };
  let mode: "display" | "edit" = "display";
  let value = "";
  let error: string | null = null;
  let pending = false;
  let sourceStem = "";
  let destroyed = false;
  const renameSignal = getVaultPresentation().renameSignal;
  let mountedEpoch =
    renameSignal.getState().tabId === current.tab.id
      ? renameSignal.getState().seq
      : 0;
  let lastConsumedTabId: string | null = null;

  const container = document.createElement("div");
  container.className = "flex min-w-0 max-w-full items-center gap-1 overflow-hidden";

  let displayControls: Array<VanillaControl<VanillaButtonOptions> | VanillaTooltip> = [];
  let editInput: VanillaControl<VanillaInputOptions> | null = null;
  let editErrorEl: HTMLDivElement | null = null;

  const teardownDisplay = () => {
    for (const control of displayControls) control.destroy();
    displayControls = [];
  };

  const teardownEdit = () => {
    editInput?.destroy();
    editInput = null;
    editErrorEl?.remove();
    editErrorEl = null;
  };

  const exitEdit = () => {
    mode = "display";
    error = null;
    render();
  };

  const commit = async (focusEditor = false) => {
    if (pending || !current.renameNote || destroyed) return;
    const next = value.trim();
    if (!next) {
      error = "name cannot be empty";
      if (editErrorEl) {
        editErrorEl.textContent = error;
        editErrorEl.hidden = false;
      }
      (editInput?.element as HTMLInputElement | undefined)?.select();
      return;
    }
    if (next === sourceStem) {
      exitEdit();
      if (focusEditor && isMarkdownPath(current.tab.path)) {
        const controller = resolveActiveController();
        controller?.focusBodyFromTitle(
          controller.getView()?.state.selection.main.head,
        );
      }
      return;
    }
    pending = true;
    editInput?.update({ disabled: true });
    const result = await current.renameNote(
      { id: current.tab.id, path: current.tab.path },
      next,
    );
    pending = false;
    if (destroyed) return;
    if (result.ok) {
      sourceStem = next;
      exitEdit();
      if (focusEditor) {
        const controller = resolveActiveController();
        controller?.focusBodyFromTitle(
          controller.getView()?.state.selection.main.head,
        );
      }
    } else {
      error = result.error;
      editInput?.update({ disabled: false });
      if (editErrorEl) {
        editErrorEl.textContent = error;
        editErrorEl.hidden = false;
      }
      (editInput?.element as HTMLInputElement | undefined)?.select();
    }
  };

  const startEdit = (stem: string) => {
    sourceStem = stem;
    value = stem;
    error = null;
    mode = "edit";
    render();
  };

  const render = () => {
    if (destroyed) return;
    teardownDisplay();
    teardownEdit();
    container.replaceChildren();

    if (mode === "edit" && current.canEdit) {
      container.className = "flex max-w-full flex-col items-center";
      const input = mountVanillaInput({
        value,
        disabled: pending,
        ariaLabel: "Note title",
        className:
          "h-6 min-w-[120px] max-w-[min(400px,60vw)] rounded border-0 bg-transparent px-2 py-0 text-left sat-type-body font-normal text-[var(--sat-text-primary)] shadow-none focus-visible:ring-0",
        attributes: {
          spellcheck: false,
          "data-basalt-leaf-title": "true",
        },
        onValueChange: (nextVal) => {
          value = nextVal;
          error = null;
          if (editErrorEl) {
            editErrorEl.textContent = "";
            editErrorEl.hidden = true;
          }
        },
      });
      const inputEl = input.element as HTMLInputElement;
      inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          void commit(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          exitEdit();
        } else if (e.key === "ArrowDown") {
          if (
            inputEl.selectionStart === inputEl.value.length &&
            inputEl.selectionEnd === inputEl.value.length
          ) {
            e.preventDefault();
            void commit(true);
          }
        }
      });
      inputEl.addEventListener("blur", () => {
        if (pending || mode !== "edit" || destroyed) return;
        const next = value.trim();
        if (!next || next === sourceStem) {
          exitEdit();
          return;
        }
        void commit(false);
      });
      editInput = input;
      container.appendChild(inputEl);

      editErrorEl = document.createElement("div");
      editErrorEl.className =
        "pt-0.5 text-center sat-type-compact text-[var(--sat-state-danger,var(--sat-accent-primary))]";
      editErrorEl.textContent = error ?? "";
      editErrorEl.hidden = !error;
      container.appendChild(editErrorEl);

      inputEl.focus();
      inputEl.select();
      return;
    }

    container.className = "flex min-w-0 max-w-full items-center gap-1 overflow-hidden";

    if (current.breadcrumbs && current.breadcrumbs.length > 0) {
      const crumbsWrap = document.createElement("div");
      crumbsWrap.className = "flex min-w-0 shrink items-center gap-0.5";
      for (const crumb of current.breadcrumbs) {
        const span = document.createElement("span");
        span.className = "flex min-w-0 items-center gap-0.5";

        const btn = mountVanillaButton({
          type: "button",
          ariaLabel: `Folder ${crumb.name}`,
          className:
            "h-auto max-w-[140px] min-w-0 shrink cursor-pointer border-none bg-transparent px-1 py-0.5 sat-type-body font-normal text-[var(--sat-text-muted)] transition-colors hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)] focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
          onClick: () => current.onRevealFolder?.(crumb.path),
        });
        const label = document.createElement("span");
        label.className = "min-w-0 truncate";
        label.textContent = crumb.name;
        btn.element.appendChild(label);

        const tip = mountVanillaTooltip({
          triggerEl: btn.element,
          text: `Reveal "${crumb.name}" in file explorer`,
        });
        displayControls.push(btn, tip);

        const sep = document.createElement("span");
        sep.className = "shrink-0 select-none sat-type-label text-[var(--sat-text-faint)]";
        sep.setAttribute("aria-hidden", "true");
        sep.textContent = "/";

        span.append(btn.element, sep);
        crumbsWrap.appendChild(span);
      }
      container.appendChild(crumbsWrap);
    }

    if (current.canEdit) {
      const titleBtn = mountVanillaButton({
        type: "button",
        ariaLabel: `Rename ${current.displayTitle}`,
        className:
          "h-auto min-w-0 max-w-full shrink-0 cursor-text truncate border-none bg-transparent px-1 py-0.5 text-left sat-type-body font-normal text-[var(--sat-text-muted)] transition-colors hover:bg-transparent focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
        onClick: () => startEdit(current.nameStem),
      });
      const titleText = document.createElement("span");
      titleText.setAttribute("data-basalt-leaf-title", "");
      titleText.className = "view-header-title min-w-0 truncate";
      titleText.textContent = current.nameStem;
      titleBtn.element.appendChild(titleText);
      displayControls.push(titleBtn);
      container.appendChild(titleBtn.element);
    } else {
      const titleText = document.createElement("span");
      titleText.setAttribute("data-basalt-leaf-title", "");
      titleText.className =
        "view-header-title min-w-0 truncate px-1 py-0.5 sat-type-body font-normal";
      titleText.textContent = current.nameStem;
      container.appendChild(titleText);
    }
  };

  const checkRenameOnOpen = () => {
    if (
      current.canEdit &&
      !isMarkdownPath(current.tab.path) &&
      current.tab.renameOnOpen &&
      lastConsumedTabId !== current.tab.id
    ) {
      lastConsumedTabId = current.tab.id;
      startEdit(current.nameStem);
      current.onConsumeRenameOnOpen?.(current.tab.id);
    }
  };

  const unsubscribeRename = renameSignal.subscribe((state) => {
    if (destroyed || !current.canEdit || isMarkdownPath(current.tab.path)) return;
    if (state.tabId === current.tab.id && state.seq > mountedEpoch) {
      mountedEpoch = state.seq;
      startEdit(current.nameStem);
    }
  });

  render();
  checkRenameOnOpen();

  return {
    element: container,
    update(next) {
      const prevTabId = current.tab.id;
      current = { ...current, ...next };
      if (current.tab.id !== prevTabId) {
        const s = renameSignal.getState();
        mountedEpoch = s.tabId === current.tab.id ? s.seq : 0;
        mode = "display";
        error = null;
      }
      if (mode === "display") render();
      checkRenameOnOpen();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribeRename();
      teardownDisplay();
      teardownEdit();
      container.remove();
    },
  };
}
