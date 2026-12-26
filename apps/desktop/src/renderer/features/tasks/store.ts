import { createSignalStore, type SignalStore } from "@workspace/utils/pure";
import type { TaskEditTarget } from "./types";

export interface TaskModalState {
  isOpen: boolean;
  mode: "create" | "edit";
  editTarget: TaskEditTarget | null;
  openCreate: () => void;
  openEdit: (target: TaskEditTarget) => void;
  close: () => void;
}

export type TaskModalStore = SignalStore<TaskModalState>;

/** Modal open/close + mode state for the create/edit task dialog. */
export function createTaskModalStore(): TaskModalStore {
  return createSignalStore<TaskModalState>((set) => ({
    isOpen: false,
    mode: "create",
    editTarget: null,
    openCreate: () => set({ isOpen: true, mode: "create", editTarget: null }),
    openEdit: (editTarget) => set({ isOpen: true, mode: "edit", editTarget }),
    close: () => set({ isOpen: false }),
  }));
}
