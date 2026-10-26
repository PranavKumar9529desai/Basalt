import { AssetsBrowser } from "../../features/assets";
import { useWorkspaceActions } from "../../shared";

/**
 * Assets view — the right dock's registered view.
 * Self-contained: reads its own store, fetches data on mount. Opening an
 * asset goes through the shared `openNote` dispatch, so media opens in the
 * asset leaf and everything else goes to the OS.
 */
export function AssetsView() {
  const { openNote } = useWorkspaceActions();
  return <AssetsBrowser onOpen={(path) => void openNote(path)} />;
}
