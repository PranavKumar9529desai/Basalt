import { TagsView as TagsList, type TagCountsAppLike } from "../../features/tags";
import type { WorkspaceLeaf } from "../../features/workspace";
import { useShellLeafVisibility } from "../../shared/hooks/useShellLeafVisibility";

/**
 * Right-dock Tags section (ADR-011 view registry). Shell glue only: the
 * view pulls counts/records from the App hub while its leaf is visible
 * (ADR-0139); this wrapper injects `app` + the visibility-adapted leaf.
 */
export function TagsView({
  leaf,
  app,
}: { leaf?: WorkspaceLeaf | null; app?: TagCountsAppLike | null } = {}) {
  const visibilityLeaf = useShellLeafVisibility(leaf);
  return <TagsList app={app} leaf={visibilityLeaf} />;
}
