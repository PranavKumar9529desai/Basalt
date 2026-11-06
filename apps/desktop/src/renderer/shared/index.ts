// This barrel is PURE: importing it must never execute registrations. Command
// and benchmark registration lives in `app-shell/contributions.ts`, which calls
// these functions explicitly on boot (see CONVENTIONS §2.6).
//
// editorCommands / tableCommands / devBenchmarks are NOT re-exported here:
// editorCommands pulls the CodeMirror vendor graph (+ paste pipeline), which has
// no reason to sit on the boot critical path — palette entries are user-triggered
// and cannot fire before first paint. They load from `app-shell/deferred.ts`
// right after the first painted frame (idle prefetch).
export { registerWorkspaceCommands } from "./commands/workspaceCommands";
export { registerOnboardingCommands } from "./commands/onboardingCommands";
export { registerBenchmarkEntries } from "./benchmarks/registrations";

export { CommunityPluginProvider } from "./components/CommunityPluginProvider";
export { useViewServices } from "./hooks/useViewServices";
export { useShellCommands } from "./hooks/useShellCommands";
export { LeafHeader } from "./components/LeafHeader";
export { useCalendar } from "./hooks/useCalendar";
export { openPeriodicNoteAt, navigatePeriodicNote } from "./hooks/usePeriodicNotes";
export {
  resolveActiveController,
  startEditorContextSync,
} from "./actions/activeEditor";
export { useBacklinkMentions } from "./hooks/useBacklinkMentions";
export { useWorkspace } from "./hooks/useWorkspace";
export { useVaultTree } from "../features/vault";
export {
  useActiveNoteTab,
  usePublishVaultUi,
  useRecentsTracking,
} from "./hooks/workspaceShellHooks";
export { useVaultUiStore } from "../features/vault";
export {
  openNote,
  revealFolder,
  findLinkTarget,
  refreshTree,
  createNoteFromQuery,
} from "./actions/workspaceActions";
export { useBacklinkPanel } from "./hooks/useBacklinkPanel";
export type { BacklinkPanel } from "./hooks/useBacklinkPanel";
export { useGestures } from "./gestures";
export { workspaceService } from "./services/workspaceService";
export type { WorkspacePort, WorkspaceLeaf } from "./services/workspaceService";
export { bootstrapSession } from "./session/bootstrapSession";
