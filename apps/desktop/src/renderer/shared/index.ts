// This barrel is PURE: importing it must never execute registrations. The
// first-party command contributions are one declaration list in
// `shared/commands/firstPartyDeclarations.ts`, contributed from
// `app-shell/contributions.ts` (see CONVENTIONS §2.6).
export { registerBenchmarkEntries } from "./benchmarks/registrations";

export { CommunityPluginProvider } from "./components/CommunityPluginProvider";
export { LeafHeader } from "./components/LeafHeader";
export { useCalendar } from "./hooks/useCalendar";
export {  openPeriodicNoteAt } from "./hooks/usePeriodicNotes";

export { useVaultTree } from "../features/vault";
export { useActiveNoteTab } from "./hooks/workspaceShellHooks";

export { useBacklinkPanel } from "./hooks/useBacklinkPanel";
export { useOutgoingPanel } from "./hooks/useOutgoingPanel";

export { useGestures } from "./gestures";



