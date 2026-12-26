/**
 * Pure vanilla DOM create/edit dialog for the calendar leaf. Uses
 * `@workspace/ui/components/ui/vanilla-primitive` controls and zero React
 * imports (ADR-0151). Native `<input type="checkbox">` and `<textarea>` are
 * used until #637 adds checkbox/textarea vanilla primitives.
 */

import {
  mountVanillaButton,
  mountVanillaDialog,
  mountVanillaInput,
  mountVanillaSegmentedControl,
  mountVanillaToggle,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaDialog,
  type VanillaInputOptions,
  type VanillaSegmentedControl,
  type VanillaToggleOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  DIALOG_CONTENT_CLASS,
  DIALOG_OVERLAY_CLASS,
} from "@workspace/ui/lib/dialogClasses";
import { DisposableStore } from "@workspace/utils/pure";
import {
  EVENT_COLORS,
  formatDraftDateInput,
  isDone,
  normalizePriorityBucket,
  PRIORITY_OPTIONS,
  setDraftAllDay,
  type EventDraft,
} from "../lib/engine";
import type { CalendarEvent } from "../types";

export type EventDialogTarget =
  | { mode: "create" }
  | { mode: "edit"; uid: string }
  | null;

export interface EventFormDialogState {
  readonly dialog: EventDialogTarget;
  readonly editingEvent: CalendarEvent | null;
  readonly form: EventDraft;
}

export interface EventFormDialogCallbacks {
  readonly setForm: (updater: (prev: EventDraft) => EventDraft) => void;
  readonly onSubmit: () => void;
  readonly onDelete: () => void;
  readonly onToggleDone: () => void;
  readonly onOpenLinkedNote?: (path: string) => void;
  readonly onClose: () => void;
}

export interface EventFormDialogHandle {
  update(
    next: EventFormDialogState,
    callbacks?: Partial<EventFormDialogCallbacks>,
  ): void;
  destroy(): void;
}

function priorityKey(priority: number | undefined): string {
  const bucket = normalizePriorityBucket(priority);
  return bucket === undefined ? "none" : String(bucket);
}

function deleteConfirmText(title: string): string {
  return `Deletes the event "${title.trim() || "Untitled event"}"`;
}

function createField(
  labelText: string,
  htmlFor?: string,
): {
  field: HTMLDivElement;
  label: HTMLLabelElement;
} {
  const field = document.createElement("div");
  field.className = "event-calendar-field";
  const label = document.createElement("label");
  label.className = "event-calendar-label sat-type-compact";
  label.textContent = labelText;
  if (htmlFor) label.setAttribute("for", htmlFor);
  field.appendChild(label);
  return { field, label };
}

function mountSyncedInput(
  disposables: DisposableStore,
  options: {
    id: string;
    type?: string;
    value: string;
    placeholder?: string;
    onValue: (next: string) => void;
  },
): VanillaControl<VanillaInputOptions> {
  const control = mountVanillaInput({
    id: options.id,
    type: options.type,
    value: options.value,
    className: "event-calendar-input",
    attributes: options.placeholder
      ? { placeholder: options.placeholder }
      : undefined,
    onValueChange: (next) => options.onValue(next),
  });
  const handleDomValue = () => {
    options.onValue((control.element as HTMLInputElement).value);
  };
  disposables.addEventListener(control.element, "input", handleDomValue);
  disposables.addEventListener(control.element, "change", handleDomValue);
  return control;
}

/**
 * Mount the native calendar event create/edit dialog. Call `update()` with
 * each state snapshot; controls stay mounted across form edits so focus is
 * preserved.
 */
export function mountEventFormDialog(
  initial: EventFormDialogState,
  initialCallbacks: EventFormDialogCallbacks,
  container?: HTMLElement,
): EventFormDialogHandle {
  const disposables = new DisposableStore();
  let state: EventFormDialogState = { ...initial };
  let callbacks: EventFormDialogCallbacks = { ...initialCallbacks };
  let destroyed = false;

  const headingEl = document.createElement("h2");
  headingEl.className =
    "sat-type-title font-semibold text-[var(--sat-text-primary)]";

  const headerEl = document.createElement("div");
  headerEl.className = "event-calendar-dialog-header";
  headerEl.appendChild(headingEl);

  const formWrap = document.createElement("div");
  formWrap.className = "event-calendar-form";

  const titleField = createField("Title", "event-title");
  const titleInput = mountSyncedInput(disposables, {
    id: "event-title",
    value: state.form.title,
    placeholder: "Event title",
    onValue: (next) => {
      if (next !== state.form.title) {
        callbacks.setForm((f) => ({ ...f, title: next }));
      }
    },
  });
  titleField.field.appendChild(titleInput.element);

  const datesRow = document.createElement("div");
  datesRow.className = "event-calendar-two-col";

  const startField = createField("Starts", "event-date");
  const startInput = mountSyncedInput(disposables, {
    id: "event-date",
    type: state.form.allDay ? "date" : "datetime-local",
    value: formatDraftDateInput(state.form, "date"),
    onValue: (next) => {
      if (next !== formatDraftDateInput(state.form, "date")) {
        callbacks.setForm((f) => ({ ...f, date: next }));
      }
    },
  });
  startField.field.appendChild(startInput.element);

  const endField = createField("Ends", "event-end");
  const endInput = mountSyncedInput(disposables, {
    id: "event-end",
    type: state.form.allDay ? "date" : "datetime-local",
    value: formatDraftDateInput(state.form, "endDate"),
    onValue: (next) => {
      if (next !== formatDraftDateInput(state.form, "endDate")) {
        callbacks.setForm((f) => ({ ...f, endDate: next }));
      }
    },
  });
  endField.field.appendChild(endInput.element);
  datesRow.append(startField.field, endField.field);

  const allDayRow = document.createElement("div");
  allDayRow.className = "event-calendar-row";
  const allDayInput = document.createElement("input");
  allDayInput.id = "event-allday";
  allDayInput.type = "checkbox";
  allDayInput.className = "event-calendar-checkbox";
  allDayInput.checked = state.form.allDay;
  disposables.addEventListener(allDayInput, "change", () => {
    callbacks.setForm((f) => setDraftAllDay(f, allDayInput.checked));
  });
  const allDayLabel = document.createElement("label");
  allDayLabel.className = "event-calendar-label sat-type-compact";
  allDayLabel.setAttribute("for", "event-allday");
  allDayLabel.textContent = "All day";
  allDayRow.append(allDayInput, allDayLabel);

  const styleRow = document.createElement("div");
  styleRow.className = "event-calendar-two-col";

  const colorField = createField("Color");
  const colorGrid = document.createElement("div");
  colorGrid.className = "event-calendar-colors";
  const swatchControls = new Map<
    string,
    VanillaControl<VanillaToggleOptions>
  >();
  for (const color of EVENT_COLORS) {
    const toggle = mountVanillaToggle({
      pressed: state.form.color === color.id,
      ariaLabel: color.label,
      className: "event-calendar-swatch",
      attributes: {
        style: `background:${color.token}`,
        "data-active": String(state.form.color === color.id),
      },
      onPressedChange: () => {
        callbacks.setForm((f) => ({
          ...f,
          color: f.color === color.id ? undefined : color.id,
        }));
      },
    });
    swatchControls.set(color.id, toggle);
    colorGrid.appendChild(toggle.element);
  }
  colorField.field.appendChild(colorGrid);

  const priorityField = document.createElement("div");
  priorityField.className = "event-calendar-field";
  const priorityControl: VanillaSegmentedControl = mountVanillaSegmentedControl(
    {
      name: "event-priority",
      ariaLabel: "Priority",
      value: priorityKey(state.form.priority),
      unstyled: true,
      className: "event-calendar-row event-calendar-priority",
      itemClassName: "event-calendar-priority-item",
      items: PRIORITY_OPTIONS.map((opt) => ({
        value: opt.value === undefined ? "none" : String(opt.value),
        text: opt.label,
      })),
      onValueChange: (next) => {
        const matched = PRIORITY_OPTIONS.find(
          (opt) =>
            (opt.value === undefined ? "none" : String(opt.value)) === next,
        );
        if (matched) {
          callbacks.setForm((f) => ({ ...f, priority: matched.value }));
        }
      },
    },
  );
  priorityField.appendChild(priorityControl.element);
  styleRow.append(colorField.field, priorityField);

  const metaRow = document.createElement("div");
  metaRow.className = "event-calendar-two-col";

  const locationField = createField("Location", "event-location");
  const locationInput = mountSyncedInput(disposables, {
    id: "event-location",
    value: state.form.location,
    placeholder: "Room, link, or place",
    onValue: (next) => {
      if (next !== state.form.location) {
        callbacks.setForm((f) => ({ ...f, location: next }));
      }
    },
  });
  locationField.field.appendChild(locationInput.element);

  const linkedField = createField("Linked note", "event-linked-note");
  const linkedRow = document.createElement("div");
  linkedRow.className = "event-calendar-row";
  const linkedInput = mountSyncedInput(disposables, {
    id: "event-linked-note",
    value: state.form.linked_note,
    placeholder: "path/to/note.md",
    onValue: (next) => {
      if (next !== state.form.linked_note) {
        callbacks.setForm((f) => ({ ...f, linked_note: next }));
      }
    },
  });
  const openLinkedBtn: VanillaControl<VanillaButtonOptions> =
    mountVanillaButton({
      type: "button",
      className:
        "event-calendar-btn event-calendar-btn-secondary event-calendar-btn-sm",
      onClick: () => {
        const path = state.form.linked_note.trim();
        if (path && callbacks.onOpenLinkedNote)
          callbacks.onOpenLinkedNote(path);
      },
    });
  openLinkedBtn.element.textContent = "Open";
  linkedRow.append(linkedInput.element, openLinkedBtn.element);
  linkedField.field.appendChild(linkedRow);
  metaRow.append(locationField.field, linkedField.field);

  const descriptionField = createField("Description", "event-description");
  const descriptionInput = document.createElement("textarea");
  descriptionInput.id = "event-description";
  descriptionInput.className = "event-calendar-textarea";
  descriptionInput.placeholder = "Description (optional)";
  descriptionInput.value = state.form.description;
  disposables.addEventListener(descriptionInput, "input", () => {
    const next = descriptionInput.value;
    if (next !== state.form.description) {
      callbacks.setForm((f) => ({ ...f, description: next }));
    }
  });
  descriptionField.field.appendChild(descriptionInput);

  formWrap.append(
    titleField.field,
    datesRow,
    allDayRow,
    styleRow,
    metaRow,
    descriptionField.field,
  );

  const footerEl = document.createElement("div");
  footerEl.className = "event-calendar-dialog-footer";

  const toggleDoneBtn: VanillaControl<VanillaButtonOptions> =
    mountVanillaButton({
      type: "button",
      className:
        "event-calendar-btn event-calendar-btn-secondary event-calendar-btn-sm",
      onClick: () => callbacks.onToggleDone(),
    });

  const deleteBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className:
      "event-calendar-btn event-calendar-btn-destructive event-calendar-btn-sm",
    attributes: { "data-agent-confirm": deleteConfirmText(state.form.title) },
    onClick: () => callbacks.onDelete(),
  });
  deleteBtn.element.textContent = "Delete";

  const submitBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className:
      "event-calendar-btn event-calendar-btn-primary event-calendar-btn-sm",
    disabled: state.form.title.trim().length === 0,
    onClick: () => callbacks.onSubmit(),
  });

  const syncDom = () => {
    const isEdit = state.dialog?.mode === "edit";
    const titleLabel = isEdit ? "Edit event" : "New event";
    headingEl.textContent = titleLabel;

    titleInput.update({ value: state.form.title });
    const dateType = state.form.allDay ? "date" : "datetime-local";
    if (startInput.element.getAttribute("type") !== dateType) {
      startInput.element.setAttribute("type", dateType);
    }
    if (endInput.element.getAttribute("type") !== dateType) {
      endInput.element.setAttribute("type", dateType);
    }
    startInput.update({ value: formatDraftDateInput(state.form, "date") });
    endInput.update({ value: formatDraftDateInput(state.form, "endDate") });
    if (allDayInput.checked !== state.form.allDay) {
      allDayInput.checked = state.form.allDay;
    }

    for (const color of EVENT_COLORS) {
      const toggle = swatchControls.get(color.id);
      if (!toggle) continue;
      const active = state.form.color === color.id;
      toggle.update({
        pressed: active,
        attributes: {
          style: `background:${color.token}`,
          "data-active": String(active),
        },
      });
    }

    priorityControl.update({ value: priorityKey(state.form.priority) });
    locationInput.update({ value: state.form.location });
    linkedInput.update({ value: state.form.linked_note });
    const showOpen =
      isEdit &&
      state.form.linked_note.trim().length > 0 &&
      typeof callbacks.onOpenLinkedNote === "function";
    openLinkedBtn.element.hidden = !showOpen;
    if (descriptionInput.value !== state.form.description) {
      descriptionInput.value = state.form.description;
    }

    const showDone = isEdit && state.editingEvent !== null;
    if (showDone && state.editingEvent) {
      toggleDoneBtn.element.textContent = isDone(state.editingEvent)
        ? "Mark not done"
        : "Mark done";
    }
    deleteBtn.setAttributes({
      "data-agent-confirm": deleteConfirmText(state.form.title),
    });
    submitBtn.update({ disabled: state.form.title.trim().length === 0 });
    submitBtn.element.textContent = isEdit ? "Save" : "Create";

    const footerNodes: HTMLElement[] = [];
    if (showDone) footerNodes.push(toggleDoneBtn.element);
    if (isEdit) footerNodes.push(deleteBtn.element);
    footerNodes.push(submitBtn.element);
    footerEl.replaceChildren(...footerNodes);
  };

  syncDom();

  const dialog: VanillaDialog = mountVanillaDialog({
    id: "event-calendar-form-dialog",
    open: state.dialog !== null,
    modal: true,
    container,
    className: DIALOG_CONTENT_CLASS,
    overlayClassName: DIALOG_OVERLAY_CLASS,
    contentAttributes: {
      "aria-label": state.dialog?.mode === "edit" ? "Edit event" : "New event",
      "data-event-calendar-dialog": "",
    },
    onOpenChange: (open) => {
      if (!open && state.dialog !== null) callbacks.onClose();
    },
    onContentChange: (content) => {
      if (!content) return;
      content.replaceChildren(headerEl, formWrap, footerEl);
    },
  });

  const update = (
    next: EventFormDialogState,
    nextCallbacks?: Partial<EventFormDialogCallbacks>,
  ): void => {
    if (destroyed) return;
    if (nextCallbacks) callbacks = { ...callbacks, ...nextCallbacks };
    state = { ...next };
    syncDom();
    dialog.update({
      open: state.dialog !== null,
      contentAttributes: {
        "aria-label":
          state.dialog?.mode === "edit" ? "Edit event" : "New event",
        "data-event-calendar-dialog": "",
      },
    });
  };

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    dialog.destroy();
    disposables.dispose();
    titleInput.destroy();
    startInput.destroy();
    endInput.destroy();
    for (const toggle of swatchControls.values()) toggle.destroy();
    swatchControls.clear();
    priorityControl.destroy();
    locationInput.destroy();
    linkedInput.destroy();
    openLinkedBtn.destroy();
    toggleDoneBtn.destroy();
    deleteBtn.destroy();
    submitBtn.destroy();
    headerEl.remove();
    formWrap.remove();
    footerEl.remove();
  };

  return { update, destroy };
}
