import { createVanillaStore } from "@workspace/ui/components/vanillaStore";
import type { TaskEditTarget } from "./types";

interface TaskModalState {
  isOpen: boolean;
  mode: "create" | "edit";
  editTarget: TaskEditTarget | null;
  openCreate: () => void;
  openEdit: (target: TaskEditTarget) => void;
  close: () => void;
}

/** Modal open/close + mode state for the create/edit task dialog. */
export const useTaskModalStore = createVanillaStore<TaskModalState>((set) => ({
  isOpen: false,
  mode: "create",
  editTarget: null,
  openCreate: () => set({ isOpen: true, mode: "create", editTarget: null }),
  openEdit: (editTarget) => set({ isOpen: true, mode: "edit", editTarget }),
  close: () => set({ isOpen: false }),
}));
