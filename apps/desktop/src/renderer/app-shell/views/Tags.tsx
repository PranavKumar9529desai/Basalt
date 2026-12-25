import { TagsView as TagsList, type TagCountsAppLike } from "../../features/tags";
import type { WorkspaceLeaf } from "../../features/workspace";

/**
 * Right-dock Tags section (ADR-011 view registry). Thin shell glue until
 * shared registration wiring (#647) mounts the native `BasaltView`
 * directly; the feature view pulls counts/records while its leaf is visible
 * (ADR-0139).
 */
export function TagsView({
  leaf,
  app,
}: { leaf?: WorkspaceLeaf | null; app?: TagCountsAppLike | null } = {}) {
  return <TagsList app={app} leaf={leaf} />;
}
