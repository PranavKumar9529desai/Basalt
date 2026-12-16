import { createElement, type ComponentType } from "react";
import type { IDisposable } from "@workspace/utils";
import type { ViewProps } from "@workspace/views";
import type { WorkspaceLeaf } from "../features/workspace";
import type { App, ViewDescriptorInput } from "../shared/app";
import {
  leafTabInfo,
  paneIdOfLeaf,
  tabsOfLeaf,
} from "../shared/actions/workspaceLeaves";
import { registerBuiltinViews } from "./registrations";

interface LegacyLeafProps {
  leaf: WorkspaceLeaf;
  app: unknown;
}

/**
 * Adapt a `LeafPortalHost` leaf to the legacy `ViewProps` a built-in (or
 * plugin) component was written against: the tab record is projected from
 * live leaf state, and the leaf itself rides along so shell views can read
 * `leaf.pinned` / `leaf.isVisible()` / `leaf.isInSidedock()` directly.
 *
 * Pure props projection only — the pane-body DOM contract (flex outer div,
 * `data-state-key`, `[data-basalt-pane-body][data-pane-id]`) is owned by
 * `LeafPortalHost`, which re-renders this wrapper when `contentKey`
 * (view type + state version) changes, so `leafTabInfo(leaf)` stays fresh
 * after `leaf.setViewState()` mutates `leaf.state` in place. Non-stacked
 * panes mount every leaf at once, so the controller key the editor
 * registers under is the leaf id, not the shared pane id — keying by pane
 * let two Markdown tabs in one pane clobber each other.
 */
function legacyLeafWrapper(
  Component: ComponentType<ViewProps>,
): ComponentType<LegacyLeafProps> {
  return function LegacyLeaf({ leaf, app }: LegacyLeafProps) {
    "use no memo";
    return createElement(Component, {
      tab: leafTabInfo(leaf),
      leafId: leaf.id,
      paneId: paneIdOfLeaf(leaf),
      pane: tabsOfLeaf(leaf),
      leaf,
      app,
    } as ViewProps);
  };
}

/**
 * Register a legacy `ViewProps` descriptor onto `app.views`, wrapping its
 * component in `legacyLeafWrapper`; `ViewRegistry` resolves the navigation
 * default for the view type.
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
