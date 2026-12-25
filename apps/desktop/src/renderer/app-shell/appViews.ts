import { createElement, type ComponentType } from "react";
import type {
  BasaltViewDescriptor,
  ResolvedViewDescriptor,
} from "@workspace/app-api";
import type { IDisposable } from "@workspace/utils";
import type { ViewProps } from "@workspace/views";
import type { WorkspaceLeaf } from "../features/workspace";
import { defaultNavigationFor, type App, type ViewDescriptorInput } from "../shared/app";
import {
  leafTabInfo,
  paneIdOfLeaf,
  tabsOfLeaf,
} from "../shared/actions/workspaceLeaves";
import {
  createLegacyViewFactory,
  isAllowlistedLegacyView,
  type LegacyViewRenderPort,
} from "./legacyViewBridge";
import { registerBuiltinViews } from "./registrations";

interface LegacyLeafProps {
  leaf: WorkspaceLeaf;
  app: unknown;
}

export interface RegisterAppViewsOptions {
  /**
   * Optional render port adapting allowlisted legacy React views to native
   * `BasaltView` factories for `ViewHost`.
   */
  readonly renderPort?: LegacyViewRenderPort;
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

/** Register a native `BasaltView` descriptor directly on `app.views`. */
export function registerNativeView(
  app: App,
  view: BasaltViewDescriptor,
): IDisposable {
  return app.views.register({
    ...view,
    title: view.title ?? view.name,
    extensions: view.extensions ? [...view.extensions] : undefined,
    dockable: view.dockable ? [...view.dockable] : undefined,
  });
}

/**
 * Register a legacy `ViewProps` descriptor onto `app.views`, wrapping its
 * component in `legacyLeafWrapper` for `LeafPortalHost` compatibility and
 * optionally attaching a native `createView` factory backed by `renderPort`.
 * Descriptors that already declare `createView` register natively untouched.
 */
export function registerLegacyView(
  app: App,
  view: ViewDescriptorInput | BasaltViewDescriptor,
  renderPort?: LegacyViewRenderPort,
): IDisposable {
  const title = view.title ?? view.name;
  const nativeFactory =
    "createView" in view && typeof view.createView === "function"
      ? view.createView
      : undefined;

  if (nativeFactory) {
    return app.views.register({
      ...view,
      title,
      createView: nativeFactory,
      extensions: view.extensions ? [...view.extensions] : undefined,
      dockable: view.dockable ? [...view.dockable] : undefined,
    });
  }

  const wrappedComponent = view.component
    ? legacyLeafWrapper(view.component as ComponentType<ViewProps>)
    : undefined;
  const resolved: ResolvedViewDescriptor = {
    ...view,
    title: title ?? view.type,
    name: title ?? view.type,
    navigation: view.navigation ?? defaultNavigationFor(view.type),
    component: wrappedComponent,
    extensions: view.extensions ? [...view.extensions] : undefined,
    dockable: view.dockable ? [...view.dockable] : undefined,
  };
  const bridgedFactory =
    renderPort && wrappedComponent && isAllowlistedLegacyView(view.type, view)
      ? createLegacyViewFactory(resolved, renderPort)
      : undefined;

  return app.views.register({
    ...view,
    title,
    component: wrappedComponent,
    createView: bridgedFactory,
    extensions: resolved.extensions,
    dockable: resolved.dockable,
  });
}

/**
 * Register every built-in view on the headless `app.views` registry with its
 * navigation flag resolved.
 */
export function registerAppViews(
  app: App,
  options: RegisterAppViewsOptions = {},
): () => void {
  const disposables: IDisposable[] = [];
  registerBuiltinViews((view) => {
    const handle = registerLegacyView(app, view, options.renderPort);
    disposables.push(handle);
    return handle;
  });
  return () => {
    for (const disposable of disposables) disposable.dispose();
    disposables.length = 0;
  };
}
