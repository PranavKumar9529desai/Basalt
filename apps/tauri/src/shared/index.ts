import "./benchmarks/registrations";
import "./commands/onboardingCommands";

// editorCommands / tableCommands / devBenchmarks are NOT statically imported
// here: editorCommands pulls the CodeMirror vendor graph (+ paste pipeline),
// which has no reason to sit on the boot critical path — palette entries are
// user-triggered and cannot fire before first paint. They load from
// app-shell/Shell.tsx right after the first painted frame (idle prefetch).
import "./commands/workspaceCommands"; // side-effect: tabs/pane/editor/graph/kanban commands

export { CommunityPluginProvider } from "./CommunityPluginProvider";
export { useViewServices } from "./useViewServices";
export { useShellCommands } from "./useShellCommands";
export { LeafHeader } from "./LeafHeader";
export { useCalendar } from "./useCalendar";
export { openPeriodicNoteAt, navigatePeriodicNote } from "./usePeriodicNotes";
export {
  resolveActiveController,
  startEditorContextSync,
} from "./activeEditor";
export { useBacklinkMentions } from "./useBacklinkMentions";
export { useWorkspace } from "./useWorkspace";
export { useVaultTree, useVaultNode, findVaultNode } from "../features/vault";
export {
  useActiveNoteTab,
  usePublishVaultUi,
  useRecentsTracking,
} from "./workspaceShellHooks";
export { useVaultUiStore } from "./vaultUiStore";
export {
  openNote,
  revealFolder,
  findLinkTarget,
  refreshTree,
  createNoteFromQuery,
} from "./workspaceActions";
export { useBacklinkPanel } from "./useBacklinkPanel";
export type { BacklinkPanel } from "./useBacklinkPanel";
export { useGestures } from "./gestures";
export { workspaceService } from "./workspaceService";
export type { WorkspacePort, WorkspaceLeaf } from "./workspaceService";
export { useWorkspaceToggleStore, useWorkspaceToggle } from "./useWorkspaceToggleStore";
export { bootstrapSession } from "./session/bootstrapSession";
