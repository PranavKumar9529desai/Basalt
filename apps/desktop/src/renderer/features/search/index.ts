export { searchCommandDeclarations } from "./lib/commands";

// Component re-exports (QuickSwitcher/SearchModal) are intentionally NOT
// here: Overlays lazy-imports the component modules directly. Re-exporting
// them from an entry-resident barrel (store consumers above) forces them —
// and their preview CodeMirror graph — into the boot chunk.
export { useSearchStore } from "./store";
export { DockSearch } from "./components/DockSearch";
export { searchContent, searchFiles } from "./lib/searchApi";
export { toPickerCandidate as noteToPickerCandidate } from "./lib/toPickerCandidate";
export type {
  PreviewDeps,
  SearchAppLike,
  SearchChangeBatch,
  SearchEventsLike,
  SearchOptions,
} from "./types";

