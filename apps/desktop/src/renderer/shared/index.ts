// This barrel is PURE: importing it must never execute registrations. The
// first-party command contributions are one declaration list in
// `shared/commands/firstPartyDeclarations.ts`, contributed from
// `app-shell/contributions.ts` (see CONVENTIONS §2.6).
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



