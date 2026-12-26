import { QuickSwitcherController } from "../lib/switcherController";
import type { SearchController } from "../lib/searchController";
import type { QuickSwitcherOpenOptions } from "../types";
import type { ViewRegistryLike } from "../lib/leafIcon";

export interface MountQuickSwitcherOptions {
  /** Vault-scoped search controller (e.g. `app.search`). */
  search?: SearchController | null;
  /** Called when the user confirms a vault-relative path. */
  onOpen: (path: string, options?: QuickSwitcherOpenOptions) => void;
  /** Called when the user confirms the create row or a create shortcut. */
  onCreate?: (
    name: string,
    options?: QuickSwitcherOpenOptions,
  ) => boolean | Promise<boolean>;
  /** Optional recent paths (MRU) to prioritise on empty query. */
  recentPaths?: string[];
  /** Optional lazy getter for recent paths, invoked once on switcher open. */
  getRecentPaths?: () => string[];
  /** Injected view registry for row icon resolution. */
  views?: ViewRegistryLike;
}

export interface QuickSwitcherHandle {
  destroy(): void;
}

export function mountQuickSwitcher(
  options: MountQuickSwitcherOptions,
): QuickSwitcherHandle {
  const search = options.search;
  if (!search) return { destroy() {} };

  let controller: QuickSwitcherController | null = null;
  let destroyed = false;

  const callbacks = {
    search,
    onOpen: (path: string, openOptions?: QuickSwitcherOpenOptions) =>
      options.onOpen(path, openOptions),
    onCreate: options.onCreate
      ? (name: string, openOptions?: QuickSwitcherOpenOptions) => {
          const handler = options.onCreate;
          if (!handler) return false;
          return openOptions === undefined
            ? handler(name)
            : handler(name, openOptions);
        }
      : undefined,
    recentPaths: options.recentPaths,
    getRecentPaths: options.getRecentPaths,
    views: options.views,
  };

  const createController = (): void => {
    if (destroyed || controller) return;
    controller = new QuickSwitcherController({
      search,
      onOpen: (path, openOptions) => callbacks.onOpen(path, openOptions),
      onCreate: callbacks.onCreate
        ? (name, openOptions) => callbacks.onCreate!(name, openOptions)
        : undefined,
      recentPaths: callbacks.recentPaths,
      getRecentPaths: callbacks.getRecentPaths,
      views: callbacks.views,
    });
  };

  const destroyController = (): void => {
    const current = controller;
    controller = null;
    current?.destroy();
  };

  const sync = (): void => {
    if (destroyed) return;
    if (search.getState().isSwitcherOpen) createController();
    else destroyController();
  };

  const unsubscribe = search.subscribe(() => sync());
  sync();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      destroyController();
    },
  };
}
