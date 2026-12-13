import { AssetsBrowser, type AssetsAppLike } from "../../features/assets";
import type { WorkspaceLeaf } from "../../features/workspace";
import { useShellLeafVisibility } from "../../shared/hooks/useShellLeafVisibility";
import { openNote } from "../../shared/actions/workspaceActions";

/**
 * Assets view — the right dock's registered view.
 * The browser pulls rows from the App hub only while its leaf is visible
 * (ADR-0139); opening an asset goes through the shared `openNote`
 * dispatch, so media opens in the asset leaf and everything else goes to
 * the OS.
 */
export function AssetsView({
  leaf,
  app,
}: { leaf?: WorkspaceLeaf | null; app?: AssetsAppLike | null } = {}) {
  const visibilityLeaf = useShellLeafVisibility(leaf);
  return (
    <AssetsBrowser
      app={app}
      leaf={visibilityLeaf}
      onOpen={(path) => void openNote(path)}
    />
  );
}
