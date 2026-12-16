/**
 * Create/edit form for the calendar leaf. Owns nothing but its fields — the
 * parent owns the model and commits through the autosave hook.
 */

import { Button } from "@workspace/ui/components/ui/button";
import { Checkbox } from "@workspace/ui/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/ui/dialog";
import { Input } from "@workspace/ui/components/ui/input";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@workspace/ui/components/ui/segmented-control";
import { Label } from "@workspace/ui/components/ui/label";
import { Textarea } from "@workspace/ui/components/ui/textarea";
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

export interface EventFormDialogProps {
  dialog: EventDialogTarget;
  editingEvent: CalendarEvent | null;
  form: EventDraft;
  setForm: (updater: (prev: EventDraft) => EventDraft) => void;
  onSubmit: () => void;
  onDelete: () => void;
  onToggleDone: () => void;
  onOpenLinkedNote?: (path: string) => void;
  onClose: () => void;
}

export function EventFormDialog({
  dialog,
  editingEvent,
  form,
  setForm,
  onSubmit,
  onDelete,
  onToggleDone,
  onOpenLinkedNote,
  onClose,
}: EventFormDialogProps) {
  const isEdit = dialog?.mode === "edit";
  const linkedNote = form.linked_note.trim();
  const priorityBucket = normalizePriorityBucket(form.priority);

  return (
    <Dialog open={dialog !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-label={isEdit ? "Edit event" : "New event"}>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit event" : "New event"}</DialogTitle>
        </DialogHeader>
        <div className="event-calendar-form">
          <div className="event-calendar-field">
            <Label htmlFor="event-title">Title</Label>
            <Input
              id="event-title"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Event title"
            />
          </div>

          <div className="event-calendar-two-col">
            <div className="event-calendar-field">
              <Label htmlFor="event-date">Starts</Label>
              <Input
                id="event-date"
                type={form.allDay ? "date" : "datetime-local"}
                value={formatDraftDateInput(form, "date")}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
              />
            </div>
            <div className="event-calendar-field">
              <Label htmlFor="event-end">Ends</Label>
              <Input
                id="event-end"
                type={form.allDay ? "date" : "datetime-local"}
                value={formatDraftDateInput(form, "endDate")}
                onChange={(e) =>
                  setForm((f) => ({ ...f, endDate: e.target.value }))
                }
              />
            </div>
          </div>

          <div className="event-calendar-row">
            <Checkbox.Root
              id="event-allday"
              checked={form.allDay}
              onCheckedChange={(checked) =>
                setForm((f) => setDraftAllDay(f, checked === true))
              }
            />
            <Label htmlFor="event-allday">All day</Label>
          </div>

          <div className="event-calendar-two-col">
            <div className="event-calendar-field">
              <Label>Color</Label>
              {/* Swatch grid: explicit non-migrant for Toggle (spec §6.1 — Radio decision §6.2). */}
              <div className="event-calendar-colors">
                {EVENT_COLORS.map((c) => (
                  // oxlint-disable-next-line basalt/no-aria-pressed-on-button -- swatch grid is a documented non-migrant pending the radio/segmented decision (spec §6.2)
                  <Button
                    key={c.id}
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="event-calendar-swatch"
                    style={{ background: c.token }}
                    data-active={form.color === c.id}
                    aria-label={c.label}
                    aria-pressed={form.color === c.id}
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        color: f.color === c.id ? undefined : c.id,
                      }))
                    }
                  />
                ))}
              </div>
            </div>

            <div className="event-calendar-field">
              <SegmentedControl
                name="event-priority"
                aria-label="Priority"
                value={
                  priorityBucket === undefined ? "none" : String(priorityBucket)
                }
                onValueChange={(next) =>
                  setForm((f) => ({
                    ...f,
                    priority: PRIORITY_OPTIONS.find(
                      (opt) =>
                        (opt.value === undefined ? "none" : String(opt.value)) ===
                        next,
                    )?.value,
                  }))
                }
                className="event-calendar-row"
              >
                {PRIORITY_OPTIONS.map((opt) => (
                  <SegmentedControlItem
                    key={opt.label}
                    value={
                      opt.value === undefined ? "none" : String(opt.value)
                    }
                  >
                    {opt.label}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
          </div>

          <div className="event-calendar-two-col">
            <div className="event-calendar-field">
              <Label htmlFor="event-location">Location</Label>
              <Input
                id="event-location"
                value={form.location}
                onChange={(e) =>
                  setForm((f) => ({ ...f, location: e.target.value }))
                }
                placeholder="Room, link, or place"
              />
            </div>
            <div className="event-calendar-field">
              <Label htmlFor="event-linked-note">Linked note</Label>
              <div className="event-calendar-row">
                <Input
                  id="event-linked-note"
                  value={form.linked_note}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, linked_note: e.target.value }))
                  }
                  placeholder="path/to/note.md"
                />
                {isEdit && linkedNote && onOpenLinkedNote && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onOpenLinkedNote(linkedNote)}
                  >
                    Open
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="event-calendar-field">
            <Label htmlFor="event-description">Description</Label>
            <Textarea
              id="event-description"
              value={form.description}
              onChange={(e) =>
                setForm((f) => ({ ...f, description: e.target.value }))
              }
              placeholder="Description (optional)"
            />
          </div>
        </div>
        <DialogFooter>
          {isEdit && editingEvent && (
            <Button variant="secondary" onClick={onToggleDone}>
              {isDone(editingEvent) ? "Mark not done" : "Mark done"}
            </Button>
          )}
          {isEdit && (
            <Button
              variant="destructive"
              data-agent-confirm={`Deletes the event "${form.title.trim() || "Untitled event"}"`}
              onClick={onDelete}
            >
              Delete
            </Button>
          )}
          <Button disabled={form.title.trim().length === 0} onClick={onSubmit}>
            {isEdit ? "Save" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
