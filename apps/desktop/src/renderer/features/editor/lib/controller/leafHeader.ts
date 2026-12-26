import {
  mountVanillaButton,
  mountVanillaInput,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore, basenameWithoutMd } from "@workspace/utils/pure";
import type { ViewTabInfo } from "@workspace/app-api";
import type { EditorViewServices } from "../../types";

export interface LeafHeaderOptions {
  readonly slot: HTMLElement;
  readonly services: EditorViewServices;
  readonly initialTab: ViewTabInfo;
  readonly onSubmit?: () => void;
}

export interface LeafHeaderHandle {
  updateTab(nextTab: ViewTabInfo): void;
  focusPendingTitle(): void;
  destroy(): void;
}

function focusFirstProperty(origin: HTMLElement): boolean {
  const property = origin
    .closest(".cm-scroller")
    ?.querySelector<HTMLElement>(".cm-fm-key");
  if (!property) return false;
  property.focus();
  return true;
}

function readLiveStem(services: EditorViewServices, tab: ViewTabInfo): string {
  const liveTitle = services.getTabInfo(tab.id)?.title ?? tab.title;
  return basenameWithoutMd(liveTitle);
}

/**
 * Imperative inline note title mounted inside CodeMirror's scroll header slot.
 * Renders via vanilla UI SDK controls so title state and renaming stay free of
 * React while preserving F2, auto-edit, Enter/blur commit, Esc cancel, and
 * ArrowDown navigation into frontmatter properties.
 */
export function mountLeafHeader(options: LeafHeaderOptions): LeafHeaderHandle {
  const { slot, services, onSubmit } = options;
  const disposables = new DisposableStore();
  let tab = options.initialTab;
  let mode: "display" | "edit" = "display";
  let value = "";
  let error: string | null = null;
  let pending = false;
  let cancelled = false;
  let destroyed = false;
  let sourceStem = readLiveStem(services, tab);
  let spellcheck = services.getEditorSettings?.()?.spellcheck ?? true;
  const renameSignal = services.renameSignal;
  if (!renameSignal) {
    throw new Error("EditorViewServices.renameSignal is required.");
  }

  let displayButton: VanillaControl<VanillaButtonOptions> | null = null;
  let editWrapper: HTMLDivElement | null = null;
  let editInput: VanillaControl<VanillaInputOptions> | null = null;
  let errorEl: HTMLDivElement | null = null;
  let modeDisposables = new DisposableStore();
  let pendingTitleFocus: HTMLInputElement | null = null;

  const tryFocusTitle = (inputEl: HTMLInputElement): boolean => {
    if (
      destroyed ||
      mode !== "edit" ||
      editInput?.element !== inputEl ||
      !inputEl.isConnected
    ) {
      return false;
    }
    inputEl.focus();
    if (document.activeElement !== inputEl) return false;
    inputEl.select();
    if (pendingTitleFocus === inputEl) pendingTitleFocus = null;
    return true;
  };

  const focusEditInput = (inputEl: HTMLInputElement): void => {
    pendingTitleFocus = inputEl;
    // Initial title edit can run before the leaf attaches its DOM or before
    // the loading gate reveals the editor body; the controller retries after
    // mount and when loading clears.
    tryFocusTitle(inputEl);
  };

  const currentRenameEpoch = (tabId: string): number => {
    const state = renameSignal.getState();
    return state.tabId === tabId ? state.seq : 0;
  };
  let mountedEpoch = currentRenameEpoch(tab.id);

  const destroyModeControl = (): void => {
    modeDisposables.dispose();
    modeDisposables = new DisposableStore();
    displayButton?.destroy();
    displayButton = null;
    editInput?.destroy();
    editInput = null;
    editWrapper?.remove();
    editWrapper = null;
    errorEl = null;
    pendingTitleFocus = null;
  };

  const renderError = (): void => {
    if (!editWrapper) return;
    if (!error) {
      errorEl?.remove();
      errorEl = null;
      return;
    }
    if (!errorEl) {
      errorEl = document.createElement("div");
      errorEl.className =
        "pt-1 sat-type-compact text-[var(--sat-state-danger,var(--sat-accent-primary))]";
      editWrapper.append(errorEl);
    }
    errorEl.textContent = error;
  };

  const syncSpellcheck = (): void => {
    if (editInput) {
      editInput.setAttributes({ spellcheck: String(spellcheck) });
    }
  };

  const renderDisplay = (): void => {
    destroyModeControl();
    mode = "display";
    error = null;
    const stem = readLiveStem(services, tab);
    const btn = mountVanillaButton({
      type: "button",
      className:
        "block w-full cursor-text select-text border-none bg-transparent p-0 text-left",
      attributes: {
        "data-basalt-inline-title": "true",
      },
      onClick: () => {
        if (!destroyed) enterEdit(readLiveStem(services, tab));
      },
    });
    btn.element.textContent = stem;
    modeDisposables.addEventListener(btn.element, "keydown", (event) => {
      const keyEvent = event as KeyboardEvent;
      if (keyEvent.key !== "ArrowDown") return;
      if (focusFirstProperty(btn.element)) keyEvent.preventDefault();
    });
    modeDisposables.addEventListener(btn.element, "mousedown", (event) => {
      event.stopPropagation();
    });
    displayButton = btn;
    slot.replaceChildren(btn.element);
  };

  const commit = async (submit = false): Promise<void> => {
    if (pending || destroyed) return;
    const inputEl = editInput?.element as HTMLInputElement | undefined;
    const next = (inputEl ? inputEl.value : value).trim();
    if (!next) {
      error = "name cannot be empty";
      renderError();
      inputEl?.select();
      return;
    }
    if (next === sourceStem) {
      renderDisplay();
      if (submit) onSubmit?.();
      return;
    }
    const targetTab = { id: tab.id, path: tab.path };
    pending = true;
    editInput?.update({ disabled: true });
    editInput?.setAttributes({ disabled: true });
    const result = await services.renameNote(targetTab, next);
    pending = false;
    if (destroyed) return;
    editInput?.update({ disabled: false });
    editInput?.setAttributes({ disabled: false });
    if (result.ok) {
      sourceStem = next;
      renderDisplay();
      if (submit) onSubmit?.();
    } else {
      error = result.error;
      renderError();
      (editInput?.element as HTMLInputElement | undefined)?.select();
    }
  };

  const enterEdit = (stem: string): void => {
    destroyModeControl();
    mode = "edit";
    sourceStem = stem;
    value = stem;
    error = null;
    cancelled = false;

    const wrapper = document.createElement("div");
    wrapper.className = "block w-full";
    const input = mountVanillaInput({
      value,
      disabled: pending,
      ariaLabel: "Note title",
      className: "block w-full border-none bg-transparent py-0 outline-hidden",
      attributes: {
        "data-basalt-inline-title": "true",
        spellcheck: String(spellcheck),
      },
      onValueChange: (next) => {
        value = next;
        if (error) {
          error = null;
          renderError();
        }
      },
    });
    const inputEl = input.element as HTMLInputElement;
    inputEl.value = value;
    modeDisposables.addEventListener(inputEl, "input", () => {
      value = inputEl.value;
      if (error) {
        error = null;
        renderError();
      }
    });
    modeDisposables.addEventListener(inputEl, "keydown", (event) => {
      const keyEvent = event as KeyboardEvent;
      if (keyEvent.key === "Enter") {
        keyEvent.preventDefault();
        void commit(true);
      } else if (keyEvent.key === "Escape") {
        cancelled = true;
        renderDisplay();
      } else if (keyEvent.key === "ArrowDown") {
        if (focusFirstProperty(inputEl)) keyEvent.preventDefault();
      }
    });
    modeDisposables.addEventListener(inputEl, "blur", () => {
      if (cancelled || pending || mode !== "edit" || destroyed) return;
      const next = inputEl.value.trim();
      if (!next || next === sourceStem) {
        renderDisplay();
        return;
      }
      void commit(false);
    });
    modeDisposables.addEventListener(inputEl, "mousedown", (event) => {
      event.stopPropagation();
    });

    wrapper.append(inputEl);
    editWrapper = wrapper;
    editInput = input;
    slot.replaceChildren(wrapper);
    focusEditInput(inputEl);
  };

  const commitInterruptedRename = (outgoingTab: ViewTabInfo): void => {
    if (mode !== "edit" || pending || cancelled) return;
    const inputEl = editInput?.element as HTMLInputElement | undefined;
    const next = (inputEl ? inputEl.value : value).trim();
    if (!next || next === sourceStem) return;
    void services.renameNote({ id: outgoingTab.id, path: outgoingTab.path }, next);
  };

  if (services.onEditorSettingsChanged) {
    disposables.add(
      services.onEditorSettingsChanged((settings) => {
        spellcheck = settings.spellcheck;
        syncSpellcheck();
      }),
    );
  }

  disposables.add(
    renameSignal.subscribe((state) => {
      if (destroyed || state.tabId !== tab.id) return;
      if (state.seq > mountedEpoch) {
        mountedEpoch = state.seq;
        enterEdit(readLiveStem(services, tab));
      }
    }),
  );

  renderDisplay();
  if (tab.renameOnOpen) {
    enterEdit(readLiveStem(services, tab));
    services.clearRenameOnOpen?.(tab.id);
  }

  return {
    updateTab(nextTab: ViewTabInfo): void {
      if (destroyed) return;
      const switching = nextTab.id !== tab.id || nextTab.path !== tab.path;
      if (switching) {
        commitInterruptedRename(tab);
        tab = nextTab;
        mountedEpoch = currentRenameEpoch(tab.id);
        sourceStem = readLiveStem(services, tab);
        renderDisplay();
        if (tab.renameOnOpen) {
          enterEdit(sourceStem);
          services.clearRenameOnOpen?.(tab.id);
        }
        return;
      }
      tab = nextTab;
      if (mode === "display" && displayButton) {
        displayButton.element.textContent = readLiveStem(services, tab);
      }
    },
    focusPendingTitle(): void {
      if (mode !== "edit" || !pendingTitleFocus) return;
      tryFocusTitle(pendingTitleFocus);
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      commitInterruptedRename(tab);
      disposables.dispose();
      destroyModeControl();
      slot.replaceChildren();
    },
  };
}
