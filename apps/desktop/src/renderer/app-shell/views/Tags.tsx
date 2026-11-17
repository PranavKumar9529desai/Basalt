import { TagsView as TagsList } from "../../features/tags";

/**
 * Right-dock Tags section (ADR-011 view registry). Shell glue only: the view
 * owns its data and its browse scope; searching by tag is an explicit row-menu
 * action, while a row click browses that tag's notes in place.
 */
export function TagsView() {
  return <TagsList />;
}
