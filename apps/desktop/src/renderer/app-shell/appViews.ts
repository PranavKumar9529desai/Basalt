import type {
  BasaltViewDescriptor,
  ViewFactory,
} from "@workspace/app-api";
import type { IDisposable } from "@workspace/utils/pure";
import type { App, ViewDescriptorInput } from "../shared/app";
import {
  createBuiltinViewDescriptors,
  type BuiltinViewRegistryOptions,
} from "./registrations";

export type RegisterAppViewsOptions = BuiltinViewRegistryOptions;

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
 * Register every built-in native view descriptor on the headless
 * `app.views` registry. No legacy component bridge or React wrapper.
 */
export function registerAppViews(
  app: App,
  options: RegisterAppViewsOptions,
): () => void {
  const disposables: IDisposable[] = [];
  for (const descriptor of createBuiltinViewDescriptors(options)) {
    const handle = registerNativeView(app, descriptor);
    disposables.push(handle);
  }
  return () => {
    for (const disposable of disposables) disposable.dispose();
    disposables.length = 0;
  };
}

export type { ViewDescriptorInput, ViewFactory };
