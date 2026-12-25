import { expectSuccess } from "@workspace/platform";
import type { TagCountsAppLike } from "../types";
import { TagRecordsController } from "./tagRecordsController";

export type { TagRecordsFetcher } from "./tagRecordsController";

const controllersByApp = new WeakMap<object, TagRecordsController>();

/**
 * Bind an explicit vault-scoped controller to an app hub instance.
 */
export function bindTagRecordsController(
  app: object,
  controller: TagRecordsController,
): void {
  controllersByApp.set(app, controller);
}

/**
 * Return the vault-scoped `TagRecordsController` for `app`, creating one
 * bound to `app.endpoints.queries.set_tag_record` on first access.
 *
 * When `app` is absent (e.g. isolated component tests), returns `null`.
 */
export function getTagRecordsController(
  app?: TagCountsAppLike | null,
): TagRecordsController | null {
  if (!app) return null;
  let controller = controllersByApp.get(app);
  if (!controller) {
    controller = new TagRecordsController(() => ({
      setTagRecord: (args) =>
        app.endpoints.queries.set_tag_record(args).then(expectSuccess),
    }));
    controllersByApp.set(app, controller);
  }
  return controller;
}

/**
 * Clear and dispose the controller bound to `app` (vault switch/teardown).
 */
export function resetTagRecordsForApp(app?: TagCountsAppLike | null): void {
  if (!app) return;
  controllersByApp.get(app)?.reset();
}

export function disposeTagRecordsForApp(app?: TagCountsAppLike | null): void {
  if (!app) return;
  const controller = controllersByApp.get(app);
  if (!controller) return;
  controller.dispose();
  controllersByApp.delete(app);
}
