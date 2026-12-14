import { createElement, type ComponentType } from "react";
import type { IDisposable } from "@workspace/utils";
import type { ViewProps } from "@workspace/views";
import type { WorkspaceLeaf } from "../features/workspace";
import type { App, ViewDescriptorInput } from "../shared/app";
import { leafTabInfo, paneIdOfLeaf } from "../shared/actions/workspaceLeaves";
import { registerBuiltinViews } from "./registrations";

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
  stateKey?: string;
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
  return function LegacyLeaf({ leaf, app, stateKey }: LegacyLeafProps) {
    const paneId = paneIdOfLeaf(leaf);
    // The pane-body contract the legacy shell gave every view: a flex column
    // filling the leaf, so fragment-rooted views (the editor) size correctly.
    // Non-stacked panes mount every leaf at once, so the controller key the
    // editor registers under is the leaf id, not the shared pane id —
    // keying by pane let two Markdown tabs in one pane clobber each other.
    void stateKey;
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
 * Register a legacy `ViewProps` descriptor onto `app.views`, wrapping its
 * component in `legacyLeafWrapper` and resolving its navigation default.
 */
export function registerLegacyView(
  app: App,
  view: ViewDescriptorInput,
): IDisposable {
  return app.views.register({
    ...view,
    title: view.title ?? view.name,
    component: view.component
      ? legacyLeafWrapper(view.component as ComponentType<ViewProps>)
      : undefined,
    navigation: view.navigation ?? !NON_NAVIGATION_VIEW_TYPES.has(view.type),
    extensions: view.extensions ? [...view.extensions] : undefined,
    dockable: view.dockable ? [...view.dockable] : undefined,
  });
}

/**
 * Register every built-in view on the headless `app.views` registry with its
 * navigation flag resolved.
 */
export function registerAppViews(app: App): () => void {
  const disposables: IDisposable[] = [];
  registerBuiltinViews((view) => {
    const handle = registerLegacyView(app, view);
    disposables.push(handle);
    return handle;
  });
  return () => {
    for (const disposable of disposables) disposable.dispose();
    disposables.length = 0;
  };
}
