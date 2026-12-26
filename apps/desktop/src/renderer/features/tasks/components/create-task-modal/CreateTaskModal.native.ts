//! Create/edit task modal native implementation (ADR-0151). Tasks ARE text:
//! submit composes the canonical checkbox line (`buildTaskLine`) and
//! dispatches it into the active editor at the caret (create) or in place of
//! the target line (edit). The editor doc — not an IPC write — is the single
//! file writer, so autosave persists the change and undo behaves naturally.
//! The only IPC here is the read-only `get_task_line` hydration for edit mode.

import { findActiveMarkdownEditor } from "@workspace/editor";
import type { TaskLineResult } from "@workspace/platform";
import { parseTaskSignifiers } from "@workspace/editor/pure";
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaDialog,
  type VanillaDialog,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DIALOG_CONTENT_CLASS, DIALOG_OVERLAY_CLASS } from "@workspace/ui/lib/dialogClasses";
import { cn } from "@workspace/ui/lib/utils";

import { getTaskLine } from "../../lib/rowActions";
import { createTaskModalStore, type TaskModalStore } from "../../store";
import {
  mountDateField,
  mountDescriptionField,
  mountLabeledSelect,
  mountRecurrenceField,
  mountTagField,
  type LabeledSelectHandle,
} from "./Fields.native";
import {
  GHOST_BUTTON_CLASS,
  PRIMARY_BUTTON_CLASS,
  renderTaskModalBusy,
  renderTaskModalError,
  type TaskModalContentRefs,
} from "./TaskModalContent.native";
import {
  PRIORITIES,
  RECURRENCE_PRESETS,
  STATUSES,
} from "./options";
import {
  applyTaskHydration,
  composeTaskLine,
  initialFormState,
  insertTaskLineAtCursor,
  validateTaskForm,
  type TaskFormState,
} from "./TaskFormModel.native";

export interface CreateTaskModalOptions {
  /** Current note path (or null when no note is open) for create mode. */
  getActivePath: () => string | null;
  /** Injected task-line reader; defaults to shell-bound context queries. */
  getTaskLine?: (path: string, line: number) => Promise<TaskLineResult>;
  store?: TaskModalStore;
}

export interface CreateTaskModalHandle {
  destroy(): void;
}

export function mountCreateTaskModal(
  options: CreateTaskModalOptions,
): CreateTaskModalHandle {
  let destroyed = false;
  let open = false;
  let lastMode: "create" | "edit" | null = null;
  let lastTarget: unknown = null;
  let hydrateGeneration = 0;
  let state: TaskFormState = initialFormState();
  const store = options.store ?? createTaskModalStore();

  let refs: TaskModalContentRefs | null = null;

  const syncFields = (): void => {
    if (!refs) return;
    refs.description.update({ value: state.description });
    refs.statusSelect?.update({ value: state.status });
    refs.prioritySelect.update({ value: state.priority });
    refs.due.update({ value: state.due });
    refs.scheduled.update({ value: state.scheduled });
    refs.start.update({ value: state.start });
    refs.recurrence.update({
      preset: state.recurrencePreset,
      custom: state.recurrenceCustom,
      presets: RECURRENCE_PRESETS,
    });
    refs.tagField.update({ tags: state.tags, input: state.tagInput });
  };

  const addTag = (): void => {
    const tag = state.tagInput.trim().replace(/^#/, "");
    if (tag === "") return;
    if (state.tags.includes(tag)) {
      state.tagInput = "";
      refs?.tagField.update({ tags: state.tags, input: state.tagInput });
      return;
    }
    state.tags = [...state.tags, tag];
    state.tagInput = "";
    refs?.tagField.update({ tags: state.tags, input: state.tagInput });
  };

  const handleTagKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      addTag();
    } else if (
      event.key === "Backspace" &&
      state.tagInput === "" &&
      state.tags.length > 0
    ) {
      state.tags = state.tags.slice(0, -1);
      refs?.tagField.update({ tags: state.tags, input: state.tagInput });
    }
  };

  const setError = (error: string | null): void => {
    state.error = error;
    renderTaskModalError(refs, state.error);
  };

  const handleSubmit = async (): Promise<void> => {
    const validationError = validateTaskForm(state);
    if (validationError) {
      setError(validationError);
      return;
    }
    const path = options.getActivePath();
    if (!path) {
      setError("No note is open to add the task to.");
      return;
    }
    setError(null);
    state.isSaving = true;
    renderTaskModalBusy(refs, state.isSaving, lastMode);
    try {
      const view = findActiveMarkdownEditor();
      if (!view) {
        setError(
          lastMode === "edit"
            ? "No editor is open to update the task."
            : "No editor is open to add the task to.",
        );
        return;
      }
      if (lastMode === "create") {
        insertTaskLineAtCursor(view, composeTaskLine(state, {}));
      } else if (lastTarget) {
        const target = lastTarget as { path: string; line: number };
        const doc = view.state.doc;
        const n = Math.min(Math.max(1, target.line), doc.lines);
        const line = doc.line(n);
        const indent = line.text.match(/^[ \t]*/)?.[0] ?? "";
        const docSignifiers = parseTaskSignifiers(line.text);
        const lineText = composeTaskLine(state, {
          indent,
          withStatus: true,
          preserved: docSignifiers
            ? {
                created: docSignifiers.created,
                done: docSignifiers.doneDate,
                cancelled: docSignifiers.cancelled,
                id: docSignifiers.id,
                dependsOn:
                  docSignifiers.dependsOn.length > 0
                    ? docSignifiers.dependsOn
                    : undefined,
                onCompletion: docSignifiers.onCompletion,
              }
            : undefined,
        });
        view.dispatch({
          changes: { from: line.from, to: line.to, insert: lineText },
          selection: { anchor: line.from + lineText.length },
        });
      }
      store.getState().close();
    } catch (error) {
      setError(String(error));
    } finally {
      state.isSaving = false;
      renderTaskModalBusy(refs, state.isSaving, lastMode);
    }
  };

  const resetForm = (): void => {
    state = initialFormState();
  };

  const hydrateEdit = (target: { path: string; line: number }): void => {
    const generation = ++hydrateGeneration;
    setError(null);
    (options.getTaskLine ?? getTaskLine)(target.path, target.line)
      .then((line) => {
        if (destroyed || generation !== hydrateGeneration) return;
        applyTaskHydration(state, line);
        syncFields();
      })
      .catch(() => {});
  };

  const teardownContent = (): void => {
    if (!refs) return;
    const current = refs;
    refs = null;
    for (const cleanup of current.cleanup) cleanup();
    current.description.destroy();
    current.statusSelect?.destroy();
    current.prioritySelect.destroy();
    current.due.destroy();
    current.scheduled.destroy();
    current.start.destroy();
    current.recurrence.destroy();
    current.tagField.destroy();
    current.closeButton.destroy();
    current.closeButton.element.remove();
    current.cancelButton.destroy();
    current.cancelButton.element.remove();
    current.submitButton.destroy();
    current.submitButton.element.remove();
    current.errorEl.remove();
  };

  const buildContent = (content: HTMLDivElement): void => {
    teardownContent();
    content.replaceChildren();
    const mode = lastMode ?? store.getState().mode;
    const cleanup: Array<() => void> = [];

    const closeButton = mountVanillaButton({
      type: "button",
      ariaLabel: "Close",
      className:
        "absolute top-2 right-2 inline-flex size-7 cursor-pointer items-center justify-center rounded-[min(var(--radius-md),12px)] border-0 bg-transparent p-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]",
      onClick: () => store.getState().close(),
    });
    const closeIcon = createIconSvg("x", { size: 16 });
    if (closeIcon) closeButton.element.appendChild(closeIcon);
    content.appendChild(closeButton.element);

    const header = document.createElement("div");
    header.setAttribute("data-slot", "dialog-header");
    header.className = "gap-2 flex flex-col";
    const title = document.createElement("h2");
    title.setAttribute("data-slot", "dialog-title");
    title.className = "sat-type-title leading-none font-medium";
    title.textContent = mode === "create" ? "New Task" : "Edit Task";
    const description = document.createElement("p");
    description.setAttribute("data-slot", "dialog-description");
    description.className =
      "sat-type-body text-[var(--sat-text-muted)]";
    description.textContent =
      mode === "create"
        ? "Add a task to the current note."
        : "Update the task on the current line.";
    header.append(title, description);
    content.appendChild(header);

    const form = document.createElement("form");
    form.className = "flex flex-col gap-3";
    const onSubmit = (event: Event): void => {
      event.preventDefault();
      void handleSubmit();
    };
    form.addEventListener("submit", onSubmit);
    cleanup.push(() => form.removeEventListener("submit", onSubmit));
    content.appendChild(form);

    const descriptionField = mountDescriptionField(form, {
      value: state.description,
      onChange: (value) => {
        state.description = value;
      },
    });

    const row1 = document.createElement("div");
    row1.className = "grid gap-3 sm:grid-cols-2";
    form.appendChild(row1);
    let statusSelect: LabeledSelectHandle | null = null;
    if (mode === "edit") {
      statusSelect = mountLabeledSelect(row1, {
        id: "task-status",
        label: "Status",
        value: state.status,
        options: STATUSES,
        onValueChange: (value) => {
          state.status = value;
        },
      });
    }
    const prioritySelect = mountLabeledSelect(row1, {
      id: "task-priority",
      label: "Priority",
      value: state.priority,
      options: PRIORITIES,
      className: mode === "edit" ? undefined : "sm:col-span-2",
      onValueChange: (value) => {
        state.priority = value;
      },
    });

    const row2 = document.createElement("div");
    row2.className = "grid gap-3 sm:grid-cols-2";
    form.appendChild(row2);
    const due = mountDateField(row2, {
      label: "Due",
      value: state.due,
      onChange: (value) => {
        state.due = value;
      },
    });
    const scheduled = mountDateField(row2, {
      label: "Scheduled",
      value: state.scheduled,
      onChange: (value) => {
        state.scheduled = value;
      },
    });

    const row3 = document.createElement("div");
    row3.className = "grid gap-3 sm:grid-cols-2";
    form.appendChild(row3);
    const start = mountDateField(row3, {
      label: "Start",
      value: state.start,
      onChange: (value) => {
        state.start = value;
      },
    });
    const recurrence = mountRecurrenceField(row3, {
      preset: state.recurrencePreset,
      custom: state.recurrenceCustom,
      presets: RECURRENCE_PRESETS,
      onPresetChange: (value) => {
        state.recurrencePreset = value;
      },
      onCustomChange: (value) => {
        state.recurrenceCustom = value;
      },
    });

    const tagField = mountTagField(form, {
      tags: state.tags,
      input: state.tagInput,
      onRemove: (tag) => {
        state.tags = state.tags.filter((entry) => entry !== tag);
        refs?.tagField.update({ tags: state.tags, input: state.tagInput });
      },
      onInputChange: (value) => {
        state.tagInput = value;
      },
      onInputKeyDown: handleTagKeyDown,
    });

    const errorEl = document.createElement("p");
    errorEl.className = "sat-type-compact text-[var(--sat-state-danger)]";
    errorEl.hidden = true;
    form.appendChild(errorEl);

    const footer = document.createElement("div");
    footer.setAttribute("data-slot", "dialog-footer");
    footer.className =
      "bg-[var(--sat-surface-3)]/50 -mx-4 -mb-4 rounded-b-xl border-t border-[var(--sat-layout-border)] p-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end";
    form.appendChild(footer);

    const cancelButton = mountVanillaButton({
      type: "button",
      className: GHOST_BUTTON_CLASS,
      onClick: () => store.getState().close(),
    });
    cancelButton.element.textContent = "Cancel";

    const submitButton = mountVanillaButton({
      type: "button",
      className: PRIMARY_BUTTON_CLASS,
      onClick: () => {
        void handleSubmit();
      },
    });

    footer.append(cancelButton.element, submitButton.element);

    refs = {
      description: descriptionField,
      statusSelect,
      prioritySelect,
      due,
      scheduled,
      start,
      recurrence,
      tagField,
      errorEl,
      submitButton,
      cancelButton,
      closeButton,
      cleanup,
    };
    renderTaskModalError(refs, state.error);
    renderTaskModalBusy(refs, state.isSaving, lastMode);
  };

  let dialog!: VanillaDialog;
  dialog = mountVanillaDialog({
    open: false,
    modal: false,
    className: cn(DIALOG_CONTENT_CLASS, "sm:max-w-lg"),
    overlayClassName: DIALOG_OVERLAY_CLASS,
    contentAttributes: { "data-slot": "dialog-content" },
    overlayAttributes: { "data-slot": "dialog-backdrop" },
    onOpenChange: (next) => {
      if (destroyed) return;
      if (!next) store.getState().close();
    },
    onContentChange: (content) => {
      if (content) buildContent(content);
      else teardownContent();
    },
  });

  const focusDescription = (): void => {
    refs?.description.control.element.focus();
  };

  const applyStore = (): void => {
    if (destroyed) return;
    const snapshot = store.getState();
    if (!snapshot.isOpen) {
      if (open) {
        open = false;
        hydrateGeneration += 1;
        dialog.setOpen(false);
        lastMode = null;
        lastTarget = null;
      }
      return;
    }
    if (!open) {
      if (snapshot.mode === "create") resetForm();
      else setError(null);
      open = true;
      lastMode = snapshot.mode;
      lastTarget = snapshot.editTarget;
      hydrateGeneration += 1;
      dialog.setOpen(true);
      focusDescription();
      if (snapshot.mode === "edit" && snapshot.editTarget) {
        hydrateEdit(snapshot.editTarget);
      }
      return;
    }
    const modeChanged = snapshot.mode !== lastMode;
    const targetChanged = snapshot.editTarget !== lastTarget;
    if (!modeChanged && !targetChanged) return;
    lastMode = snapshot.mode;
    lastTarget = snapshot.editTarget;
    hydrateGeneration += 1;
    if (snapshot.mode === "create") {
      resetForm();
    } else {
      setError(null);
    }
    if (modeChanged) {
      const content = dialog.content[0];
      if (content) buildContent(content);
      else teardownContent();
    }
    syncFields();
    if (!modeChanged) renderTaskModalError(refs, state.error);
    renderTaskModalBusy(refs, state.isSaving, lastMode);
    if (snapshot.mode === "edit" && snapshot.editTarget) {
      hydrateEdit(snapshot.editTarget);
    }
    focusDescription();
  };

  const unsubscribe = store.subscribe(applyStore);
  applyStore();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      hydrateGeneration += 1;
      unsubscribe();
      dialog.destroy();
      teardownContent();
    },
  };
}
