// Native UI entry for the tags feature (no React).
export {
  createTagsBasaltView,
  mountTagsView,
  type TagsViewProps,
  type TagsViewHandle,
} from "./components/TagsView.native";
export {
  mountTagColorStyles,
  type TagColorStylesHandle,
} from "./components/TagColorStyles.native";
export type {
  TagCountsAppLike,
  TagCountsLeafLike,
  TagEntry,
  TagRecord,
} from "./types";
