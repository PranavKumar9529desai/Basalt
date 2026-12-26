/**
 * Native Settings content column (ADR-030 §3 / ADR-0151): section header and
 * native section body (declarative spec fields or a section mount) mounted
 * once per active section and swapped with clean disposal.
 */
import type { KeybindingService } from "@workspace/keybindings/pure";
import type { EndpointTables } from "@workspace/platform";
import {
  DisposableStore,
  effect,
  signal,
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
  createSettingsModalStore,
  type SettingsModalController,
} from "../store";
import type { SettingSectionDef } from "../types";
import { mountSettingsFields } from "./layout/nativeLayout";

export interface NativeSettingsContentOptions {
  keymap?: KeybindingService;
  container?: HTMLElement;
  getEndpoints?: () => EndpointTables | null;
  store?: SettingsModalController;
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
  const settingsModal = options.store ?? createSettingsModalStore();
  const ownedSettingsData = options.settingsData
    ? null
    : createSettingsDataStore();
  const settingsData = options.settingsData ?? ownedSettingsData!;
  const ownedRegistry = options.registry ? null : createSettingsRegistry();
  const registry = options.registry ?? ownedRegistry!;
  if (!options.store) disposables.add(() => settingsModal.dispose());
  if (ownedSettingsData) disposables.add(() => ownedSettingsData.dispose());
  if (ownedRegistry) disposables.add(() => ownedRegistry.dispose());
  const modalState = settingsModal.getState();
  const activeSig = signal(modalState.activeSection);
  const querySig = signal(modalState.searchQuery);
  const settingsVersionSig = signal(0);
  let destroyed = false;

  const root = document.createElement("div");
  root.className =
    "h-full flex-1 overflow-y-auto bg-[var(--sat-surface-1)]";
  const inner = document.createElement("div");
  inner.className = "mx-auto max-w-[700px] px-10 pt-12 pb-16";
  const titleEl = document.createElement("h2");
  titleEl.className =
    "sat-type-title font-semibold text-[var(--sat-text-primary)]";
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
    if (!section) return;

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
        query: querySig,
        keymap: options.keymap,
        container: options.container,
        getEndpoints: options.getEndpoints,
      });
      return;
    }
    if (section.specs) {
      const fields = mountSettingsFields({
        specs: section.specs,
        query: querySig,
        container: options.container,
        getEndpoints: options.getEndpoints,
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
    void settingsVersionSig.get();
    activeSig.get();
    const sections = registry.getEnabled();
    const activeId = activeSig.get();
    const section =
      sections.find((s) => s.id === activeId) ??
      sections.find((s) => s.id === "general");
    renderSection(section);
  });
  disposables.add(() => renderEffect.dispose());

  const unsubscribeModal = settingsModal.subscribe((state, prev) => {
    if (state.activeSection !== prev.activeSection) {
      activeSig.set(state.activeSection);
    }
    if (state.searchQuery !== prev.searchQuery) {
      querySig.set(state.searchQuery);
    }
  });
  disposables.add(unsubscribeModal);
  const unsubscribeSettings = settingsData.subscribe(() => {
    if (!destroyed) settingsVersionSig.update((v) => v + 1);
  });
  disposables.add(unsubscribeSettings);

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
