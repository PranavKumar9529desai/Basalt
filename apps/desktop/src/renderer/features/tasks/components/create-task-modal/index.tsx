import { useLayoutEffect, useRef } from "react";

import {
  mountCreateTaskModal,
  type CreateTaskModalHandle,
} from "./CreateTaskModal.native";

interface CreateTaskModalProps {
  /** Current note path (or null when no note is open) for create mode. */
  getActivePath: () => string | null;
}

/**
 * Thin React adapter over `mountCreateTaskModal` for the overlay host
 * (wrapper cleanup deferred to #647). The native modal owns the dialog, form
 * fields, hydration, validation, and editor dispatch.
 */
export function CreateTaskModal({ getActivePath }: CreateTaskModalProps) {
  const handleRef = useRef<CreateTaskModalHandle | null>(null);
  const getActivePathRef = useRef(getActivePath);
  getActivePathRef.current = getActivePath;

  useLayoutEffect(() => {
    const handle = mountCreateTaskModal({
      getActivePath: () => getActivePathRef.current(),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  return null;
}
