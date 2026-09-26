/**
 * Create/edit form for the calendar leaf. Owns nothing but its fields — the
 * parent owns the model and commits through the autosave hook.
 */

import { Button } from "@workspace/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/ui/dialog";
import { Input } from "@workspace/ui/components/ui/input";
import { Label } from "@workspace/ui/components/ui/label";
import { isDone } from "../lib/events";
import type { CalendarEvent } from "../types";

export interface EventFormState {
  title: string;
  date: string;
  endDate: string;
  allDay: boolean;
  description: string;
  color: string | undefined;
}

export type EventDialogTarget =
  | { mode: "create" }
  | { mode: "edit"; event: CalendarEvent }
  | null;

/** Blank form for a new event (its own type's default lives here). */
export const EMPTY_FORM: EventFormState = {
  title: "",
  date: "",
  endDate: "",
  allDay: false,
  description: "",
  color: undefined,
};

/** Event chips paint `--sat-*` tokens, never raw hex (ADR-002). */
export const EVENT_COLORS: { id: string; label: string; token: string }[] = [
  { id: "accent", label: "Accent", token: "var(--sat-accent-primary)" },
  { id: "teal", label: "Teal", token: "var(--sat-state-success, #3ba55c)" },
  { id: "rose", label: "Rose", token: "var(--sat-state-danger, #d9534f)" },
  { id: "amber", label: "Amber", token: "var(--sat-state-warning, #d9a441)" },
  { id: "violet", label: "Violet", token: "var(--sat-state-info, #8b7fd4)" },
];

export interface EventFormDialogProps {
  dialog: EventDialogTarget;
  form: EventFormState;
  setForm: (updater: (prev: EventFormState) => EventFormState) => void;
  onSubmit: () => void;
  onDelete: () => void;
  onToggleDone: () => void;
  onClose: () => void;
}

export function EventFormDialog({
  dialog,
  form,
  setForm,
  onSubmit,
  onDelete,
  onToggleDone,
  onClose,
}: EventFormDialogProps) {
  return (
<Dialog open={dialog !== null} onOpenChange={(open) => !open && onClose()}>
        <DialogContent aria-label={dialog?.mode === "edit" ? "Edit event" : "New event"}>
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "edit" ? "Edit event" : "New event"}</DialogTitle>
          </DialogHeader>
          <div className="event-calendar-form">
            <Label htmlFor="event-title">Title</Label>
            <Input
              id="event-title"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Event title"
            />
            <Label htmlFor="event-date">Date</Label>
            <Input
              id="event-date"
              type={form.allDay ? "date" : "datetime-local"}
              value={form.allDay ? form.date.slice(0, 10) : form.date}
              onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
            />
            <Label htmlFor="event-end">Ends</Label>
            <Input
              id="event-end"
              type={form.allDay ? "date" : "datetime-local"}
              value={form.allDay ? form.endDate.slice(0, 10) : form.endDate}
              onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
            />
            <div className="event-calendar-row">
              <input
                id="event-allday"
                type="checkbox"
                checked={form.allDay}
                onChange={(e) => setForm((f) => ({ ...f, allDay: e.target.checked }))}
              />
              <Label htmlFor="event-allday">All day</Label>
            </div>
            <Label>Color</Label>
            <div className="event-calendar-colors">
              {EVENT_COLORS.map((c) => (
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
            <Label htmlFor="event-description">Description</Label>
            <textarea
              id="event-description"
              className="event-calendar-textarea"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Description (optional)"
            />
          </div>
          <DialogFooter>
            {dialog?.mode === "edit" && (
              <Button
                variant="secondary"
                onClick={onToggleDone}
              >
                {dialog.event && isDone(dialog.event)
                  ? "Mark not done"
                  : "Mark done"}
              </Button>
            )}
            {dialog?.mode === "edit" && (
              <Button variant="destructive" onClick={onDelete}>
                Delete
              </Button>
            )}
            <Button disabled={form.title.trim().length === 0} onClick={onSubmit}>
              {dialog?.mode === "edit" ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}
