/**
 * Temporary thin React wrapper over `mountEventFormDialog` (`eventFormDialog.ts`).
 * Kept only while unowned `scripts/checks/test-scope.allow/` references
 * `EventFormDialog.agent.test.tsx`. Zero form logic or suppressions.
 */

import { useEffect, useRef } from "react";
import type { EventDraft } from "../lib/engine";
import type { CalendarEvent } from "../types";
import {
  mountEventFormDialog,
  type EventDialogTarget,
  type EventFormDialogHandle,
} from "./eventFormDialog";

export type { EventDialogTarget };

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

export function EventFormDialog(props: EventFormDialogProps) {
  const handleRef = useRef<EventFormDialogHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const initial = propsRef.current;
    const handle = mountEventFormDialog(
      {
        dialog: initial.dialog,
        editingEvent: initial.editingEvent,
        form: initial.form,
      },
      {
        setForm: (updater) => propsRef.current.setForm(updater),
        onSubmit: () => propsRef.current.onSubmit(),
        onDelete: () => propsRef.current.onDelete(),
        onToggleDone: () => propsRef.current.onToggleDone(),
        onOpenLinkedNote: initial.onOpenLinkedNote
          ? (path) => propsRef.current.onOpenLinkedNote?.(path)
          : undefined,
        onClose: () => propsRef.current.onClose(),
      },
    );
    handleRef.current = handle;
    return () => {
      handleRef.current = null;
      handle.destroy();
    };
  }, []);

  useEffect(() => {
    handleRef.current?.update(
      {
        dialog: props.dialog,
        editingEvent: props.editingEvent,
        form: props.form,
      },
      {
        onOpenLinkedNote: props.onOpenLinkedNote
          ? (path) => propsRef.current.onOpenLinkedNote?.(path)
          : undefined,
      },
    );
  }, [props.dialog, props.editingEvent, props.form, props.onOpenLinkedNote]);

  return null;
}
