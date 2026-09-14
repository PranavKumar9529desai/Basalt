/**
 * useTaskActions — read-only task IPC wraps (ADR-048).
 * Mutations do NOT go through IPC: create/edit compose text and dispatch
 * into the editor doc (the editor is the single file writer — autosave
 * persists). Only hydration (`get_task_line`) hits Rust.
 */
import { invoke } from "@tauri-apps/api/core";
import { useCallback } from "react";
import type { TaskLineResult } from "../types";


export function useTaskActions() {
  /** Read a single task line's parsed components (for the edit modal). */
  const getTaskLine = useCallback(async (path: string, lineNumber: number) => {
    return invoke<TaskLineResult>("get_task_line", {
      path,
      lineNumber,
    });
  }, []);

  return { getTaskLine };
}
