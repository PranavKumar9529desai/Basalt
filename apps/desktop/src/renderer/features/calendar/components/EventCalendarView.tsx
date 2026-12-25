/**
 * Temporary thin React wrapper over the native `@fullcalendar/core` view
 * (`eventCalendarNative.ts`). Kept only until unowned `app-shell/registrations.ts`
 * switches `type: "calendar"` to `createView: createEventCalendarView`.
 * Contains zero `@fullcalendar/react` imports and zero calendar UI logic.
 */

import { memo, useEffect, useRef } from "react";
import { type ViewProps } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { useEventCalendar } from "../hooks/useEventCalendar";
import {
  mountEventCalendar,
  type EventCalendarHandle,
} from "./eventCalendarNative";

/** Remount the calendar surface on doc change to reset transient UI state. */
export const EventCalendarView = memo(function EventCalendarView(props: ViewProps) {
  return (
    <EventCalendarViewContent
      key={`${props.tab.path}:${props.tab.docEpoch ?? 0}`}
      {...props}
    />
  );
});

const EventCalendarViewContent = memo(function EventCalendarViewContent({
  tab,
}: ViewProps) {
  let openNote: ((path: string) => Promise<string | null>) | undefined;
  try {
    openNote = useViewServices().openNote;
  } catch {
    // Services may be omitted in isolated unit tests.
  }

  const {
    model,
    isLoaded,
    hasConflict,
    applyMutation,
    resolveConflictKeepMine,
    resolveConflictReload,
  } = useEventCalendar({ tab });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<EventCalendarHandle | null>(null);
  const initialRef = useRef({ model, isLoaded, hasConflict });
  const callbacksRef = useRef({
    applyMutation,
    resolveConflictKeepMine,
    resolveConflictReload,
    openNote,
  });
  callbacksRef.current = {
    applyMutation,
    resolveConflictKeepMine,
    resolveConflictReload,
    openNote,
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handle = mountEventCalendar(container, {
      initial: initialRef.current,
      port: {
        applyMutation: (updater) => callbacksRef.current.applyMutation(updater),
        resolveConflictKeepMine: () =>
          callbacksRef.current.resolveConflictKeepMine(),
        resolveConflictReload: () =>
          callbacksRef.current.resolveConflictReload(),
        openNote: callbacksRef.current.openNote
          ? (path) => callbacksRef.current.openNote!(path)
          : undefined,
      },
    });
    handleRef.current = handle;
    return () => {
      handleRef.current = null;
      handle.destroy();
    };
  }, []);

  useEffect(() => {
    handleRef.current?.updateDocument({ model, isLoaded, hasConflict });
  }, [model, isLoaded, hasConflict]);

  return <div ref={containerRef} className="h-full w-full" />;
});
