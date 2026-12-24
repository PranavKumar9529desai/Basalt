// Lazy UI entry for the tags feature.
export { TagsView } from "./components/TagsView";
export type { TagsViewProps } from "./components/TagsView";
export { TagColorStyles } from "./components/TagColorStyles";
export type { TagColorStylesProps } from "./components/TagColorStyles";

// TEMPORARY (until T14): pre-existing domain type surface. Runtime API lives
// only in `./runtime`.
export type {
  TagCountsAppLike,
  TagCountsLeafLike,
  TagEntry,
  TagRecord,
} from "./types";
