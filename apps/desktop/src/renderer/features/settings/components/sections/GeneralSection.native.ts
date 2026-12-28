/**
 * Native General settings section: the Updates group (current version,
 * autoCheckUpdates toggle, manual check, and inline state feedback) composed
 * above the declarative general preference specs.
 */
import type { HostUpdateController } from "@workspace/app-api";
import type { EndpointTables } from "@workspace/platform";
import { DisposableStore, signal, type ReadonlySignal } from "@workspace/utils/pure";
import type { SettingsDataStore } from "../../lib/settings-data";
import { GENERAL_SPECS } from "../../lib/specs/general";
import { mountSettingsFields } from "../layout/nativeLayout";
import { mountUpdatesSection } from "./UpdatesSection.native";

export interface MountGeneralSectionOptions {
  readonly updates?: HostUpdateController;
  readonly settingsData?: SettingsDataStore;
  readonly query?: ReadonlySignal<string>;
  readonly container?: HTMLElement;
  readonly getEndpoints?: () => EndpointTables | null;
}

export interface GeneralSectionHandle {
  readonly element: HTMLDivElement;
  destroy(): void;
}

export function mountGeneralSection(
  containerEl: HTMLElement,
  options: MountGeneralSectionOptions = {},
): GeneralSectionHandle {
  const disposables = new DisposableStore();
  const root = document.createElement("div");
  root.className = "space-y-6";

  if (options.updates) {
    const updates = mountUpdatesSection(root, {
      controller: options.updates,
      ...(options.query ? { query: options.query } : {}),
    });
    updates.element.setAttribute("data-settings-updates-group", "");
    disposables.add(() => updates.destroy());
  }

  const fields = mountSettingsFields({
    specs: GENERAL_SPECS.filter((spec) => spec.key !== "autoCheckUpdates"),
    query: options.query ?? signal(""),
    ...(options.settingsData ? { settingsData: options.settingsData } : {}),
    ...(options.getEndpoints ? { getEndpoints: options.getEndpoints } : {}),
    ...(options.container ? { container: options.container } : {}),
  });
  root.appendChild(fields.element);
  disposables.add(() => fields.destroy());
  containerEl.appendChild(root);

  return {
    element: root,
    destroy() {
      disposables.dispose();
      root.remove();
    },
  };
}
