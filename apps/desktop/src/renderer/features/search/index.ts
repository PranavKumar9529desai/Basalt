// Lazy UI entry for the search feature.
import { lazy } from "react";

export const DockSearch = lazy(() =>
  import("./components/DockSearch").then((m) => ({ default: m.DockSearch })),
);

// TEMPORARY (until T14): pre-existing compatibility exports for commands
// and pure search helpers. Runtime API lives only in `./runtime`.
export { searchCommandDeclarations } from "./lib/commands";
export { useSearch } from "./lib/useSearch";
export { searchContent, searchFiles } from "./lib/searchApi";
export { toPickerCandidate as noteToPickerCandidate } from "./lib/toPickerCandidate";
export type {
  PreviewDeps,
  SearchAppLike,
  SearchChangeBatch,
  SearchEventsLike,
  SearchOptions,
} from "./types";
