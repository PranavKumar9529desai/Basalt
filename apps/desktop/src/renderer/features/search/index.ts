// Lazy UI entry for the search feature.
export { searchCommandDeclarations } from "./lib/commands";
export { searchContent, searchFiles } from "./lib/searchApi";
export { toPickerCandidate as noteToPickerCandidate } from "./lib/toPickerCandidate";
export { createSearchBasaltView } from "./components/DockSearch.native";
export { mountSearchModal } from "./components/SearchModal.native";
export { mountQuickSwitcher } from "./components/QuickSwitcher.native";
export type {
  PreviewDeps,
  SearchAppLike,
  SearchChangeBatch,
  SearchEventsLike,
  SearchOptions,
  QuickSwitcherOpenOptions,
  FileResult,
} from "./types";
