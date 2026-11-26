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
export { registerBookmarksCommands } from "./commands/bookmarkCommands";
export { registerVaultFileCommands } from "./commands/vaultFileCommands";
export { registerVaultAdvancedCommands } from "./commands/vaultAdvancedCommands";
export { registerOnboardingCommands } from "./commands/onboardingCommands";
export { registerBenchmarkEntries } from "./benchmarks/registrations";

export { CommunityPluginProvider } from "./components/CommunityPluginProvider";
export { useViewServices } from "./hooks/useViewServices";
export { useShellPickerServices } from "./hooks/useShellPickerServices";
export { useShellCommands } from "./hooks/useShellCommands";
export { LeafHeader } from "./components/LeafHeader";
export { useCalendar } from "./hooks/useCalendar";
export {  openPeriodicNoteAt } from "./hooks/usePeriodicNotes";
export { 
  startEditorContextSync,
} from "./actions/activeEditor";

export { useWorkspace } from "./hooks/useWorkspace";
export { useVaultTree } from "../features/vault";
export {
  useActiveNoteTab,
  usePublishVaultUi,
  useRecentsTracking,
} from "./hooks/workspaceShellHooks";
export { useVaultWorkspace } from "../features/vault";

export { useBacklinkPanel } from "./hooks/useBacklinkPanel";
export { useOutgoingPanel } from "./hooks/useOutgoingPanel";

export { useGestures } from "./gestures";



