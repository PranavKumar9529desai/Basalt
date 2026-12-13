import { createElement, type ComponentType } from "react";
import { viewRegistry, type ViewProps } from "@workspace/views";
import type { WorkspaceLeaf } from "../features/workspace";
import type { App } from "../shared/app";
import { leafTabInfo, paneIdOfLeaf } from "../shared/actions/workspaceLeaves";

/**
 * Tool views that leave the active-note target unchanged when focused
 * (ADR-0139 §2.3). Every content view navigates by default.
 */
const NON_NAVIGATION_VIEW_TYPES: ReadonlySet<string> = new Set([
  "file-explorer",
  "search",
  "bookmarks",
  "recent-files",
  "backlinks",
  "outgoing-links",
  "tags",
  "assets",
  "daily-calendar",
  "editor-lens",
  "empty",
]);

interface LegacyLeafProps {
  leaf: WorkspaceLeaf;
  app: unknown;
}

/**
 * Adapt a `LeafPortalHost` leaf to the legacy `ViewProps` a built-in (or
 * plugin) component was written against: the tab record is projected from
 * live leaf state, and the leaf itself rides along so shell views can read
 * `leaf.pinned` / `leaf.isVisible()` / `leaf.isInSidedock()` directly.
 */
function legacyLeafWrapper(
  Component: ComponentType<ViewProps>,
): ComponentType<LegacyLeafProps> {
  return function LegacyLeaf({ leaf, app }: LegacyLeafProps) {
    const paneId = paneIdOfLeaf(leaf);
    // The pane-body contract the legacy shell gave every view: a flex column
    // filling the leaf, so fragment-rooted views (the editor) size correctly.
    // Non-stacked panes mount every leaf at once, so the controller key the
    // editor registers under is the leaf id, not the shared pane id —
    // keying by pane let two Markdown tabs in one pane clobber each other.
    return createElement(
      "div",
      { className: "flex h-full min-h-0 flex-col" },
      createElement(
        "div",
        {
          className: "relative flex min-h-0 flex-1 flex-col",
          "data-basalt-pane-body": "",
          "data-pane-id": paneId,
        },
        createElement(Component, {
          tab: leafTabInfo(leaf),
          paneId: leaf.id,
          leaf,
          app,
        } as ViewProps),
      ),
    );
  };
}

/**
 * Register every view on the headless `app.views` registry with its
 * navigation flag resolved. The legacy registry stays populated (entry
 * routing and plugin hosts still resolve through it); this bridge keeps the
 * two in sync, including plugin views registered after boot.
 */
export function registerAppViews(app: App): () => void {
  const disposables = new Map<string, { dispose(): void }>();
  const sync = () => {
    for (const view of viewRegistry.getAll()) {
      if (disposables.has(view.type)) continue;
      disposables.set(
        view.type,
        app.views.register({
          type: view.type,
          title: view.name,
          icon: view.icon,
          component: legacyLeafWrapper(
            view.component as ComponentType<ViewProps>,
          ),
          navigation: !NON_NAVIGATION_VIEW_TYPES.has(view.type),
          placement: view.placement,
          side: view.side,
          extensions: view.extensions ? [...view.extensions] : undefined,
          dataMode: view.dataMode,
          priority: view.priority,
          closable: view.closable,
          defaultOpen: view.defaultOpen,
          dockable: view.dockable ? [...view.dockable] : undefined,
          canPin: view.canPin,
          keepAlive: view.keepAlive,
          pluginId: view.pluginId,
          canRename: view.canRename,
          canToggleMode: view.canToggleMode,
        }),
      );
    }
    for (const type of Array.from(disposables.keys())) {
      if (!viewRegistry.get(type)) {
        disposables.get(type)?.dispose();
        disposables.delete(type);
      }
    }
  };
  sync();
  const unsubscribe = viewRegistry.subscribe(sync);
  return () => {
    unsubscribe();
    for (const disposable of disposables.values()) disposable.dispose();
    disposables.clear();
  };
}
