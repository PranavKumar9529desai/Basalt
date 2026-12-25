// Lazy UI entry for the tags feature.
import { lazy } from "react";

export const TagsView = lazy(() =>
  import("./components/TagsView").then((m) => ({ default: m.TagsView })),
);
export type { TagsViewProps } from "./components/TagsView";
export { TagColorStyles } from "./components/TagColorStyles";
export type { TagColorStylesProps } from "./components/TagColorStyles";
export { TagRecordsController } from "./lib/tagRecordsController";

// TEMPORARY (until T14): pre-existing domain type surface. Runtime API lives
// only in `./runtime`.
export type {
  TagCountsAppLike,
  TagCountsLeafLike,
  TagEntry,
  TagRecord,
} from "./types";
