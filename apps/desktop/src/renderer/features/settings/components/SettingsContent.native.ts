/**
 * Native Settings content column (ADR-030 §3 / ADR-0151): section header and
 * native section body (declarative spec cards or a section mount) mounted
 * once per active section and swapped with clean disposal.
 */
import type { HostUpdateController } from "@workspace/app-api";
import type { KeybindingService } from "@workspace/keybindings/pure";
import type { EndpointTables } from "@workspace/platform";
import {
  DisposableStore,
  effect,
} from "@workspace/utils/pure";
import {
  createSettingsRegistry,
  type SettingsRegistry,
} from "../lib/registry";
import {
  createSettingsDataStore,
  type SettingsDataStore,
} from "../lib/settings-data";
import {
  createSettingsViewController,
  type SettingsViewController,
} from "../lib/settingsViewState";
import type { SettingSectionDef } from "../types";
import { mountSettingsFields } from "./layout/nativeLayout";

export interface NativeSettingsContentOptions {
  keymap?: KeybindingService;
  container?: HTMLElement;
  getEndpoints?: () => EndpointTables | null;
  updates?: HostUpdateController;
  controller?: SettingsViewController;
  settingsData?: SettingsDataStore;
  registry?: SettingsRegistry;
}

export interface NativeSettingsContentHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

export function mountSettingsContent(
  containerEl: HTMLElement,
  options: NativeSettingsContentOptions = {},
): NativeSettingsContentHandle {
  const disposables = new DisposableStore();
  const ownedController = !options.controller;
  const ownedSettingsData = options.settingsData
    ? null
    : createSettingsDataStore();
  const settingsData = options.settingsData ?? ownedSettingsData!;
  const ownedRegistry =
    ownedController && !options.registry ? createSettingsRegistry() : null;
  const registry = options.registry ?? ownedRegistry!;
  const controller =
    options.controller ??
    createSettingsViewController({ registry, settingsData });
  if (ownedController) disposables.add(() => controller.dispose());
  if (ownedSettingsData) disposables.add(() => ownedSettingsData.dispose());
  if (ownedRegistry) disposables.add(() => ownedRegistry.dispose());
  let destroyed = false;

  const root = document.createElement("div");
  root.setAttribute("data-settings-content", "");
  root.className =
    "min-h-0 flex-1 overflow-y-auto bg-[var(--sat-surface-1)]";
  const inner = document.createElement("div");
  inner.className = "mx-auto w-full max-w-[700px] px-4 pt-8 pb-16";
  const titleEl = document.createElement("h2");
  titleEl.className =
    "sat-type-title font-semibold tracking-tight text-[var(--sat-text-primary)]";
  const descEl = document.createElement("p");
  descEl.className =
    "mt-1.5 sat-type-compact leading-relaxed text-[var(--sat-text-muted)]";
  const bodyEl = document.createElement("div");
  bodyEl.className = "mt-6";
  inner.append(titleEl, descEl, bodyEl);
  root.appendChild(inner);
  containerEl.appendChild(root);

  let mountedSection: SettingSectionDef | null = null;
  let bodyHandle: { destroy(): void } | null = null;

  const teardownBody = () => {
    if (bodyHandle) {
      bodyHandle.destroy();
      bodyHandle = null;
    }
    bodyEl.replaceChildren();
  };

  const renderSection = (section: SettingSectionDef | undefined) => {
    if (section === mountedSection) return;
    mountedSection = section ?? null;
    teardownBody();
    if (!section) {
      titleEl.textContent = "Settings";
      descEl.textContent = "";
      descEl.hidden = true;
      const empty = document.createElement("p");
      empty.className = "sat-type-compact text-[var(--sat-text-muted)]";
      empty.textContent = "No settings available.";
      bodyEl.appendChild(empty);
      bodyHandle = {
        destroy() {
          empty.remove();
        },
      };
      return;
    }

    titleEl.textContent = section.label;
    if (section.description) {
      descEl.textContent = section.description;
      descEl.hidden = false;
    } else {
      descEl.textContent = "";
      descEl.hidden = true;
    }

    if (section.mount) {
      bodyHandle = section.mount(bodyEl, {
        query: controller.searchQuery,
        keymap: options.keymap,
        container: options.container,
        getEndpoints: options.getEndpoints,
        settingsData,
        updates: options.updates,
        setActiveSection: (id) => controller.setActiveSection(id),
      });
      return;
    }
    if (section.specs) {
      const fields = mountSettingsFields({
        specs: section.specs,
        query: controller.searchQuery,
        container: options.container,
        getEndpoints: options.getEndpoints,
        settingsData,
      });
      bodyEl.appendChild(fields.element);
      bodyHandle = fields;
      return;
    }
    const empty = document.createElement("p");
    empty.className = "sat-type-compact text-[var(--sat-text-muted)]";
    empty.textContent = "No settings for this section yet.";
    bodyEl.appendChild(empty);
    bodyHandle = {
      destroy() {
        empty.remove();
      },
    };
  };

  const renderEffect = effect(() => {
    const sections = controller.sections.get();
    const activeId = controller.activeSection.get();
    const section =
      sections.find((s) => s.id === activeId) ??
      sections.find((s) => s.id === "general") ??
      sections[0];
    renderSection(section);
  });
  disposables.add(() => renderEffect.dispose());

  return {
    element: root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      teardownBody();
      disposables.dispose();
      root.remove();
    },
  };
}
