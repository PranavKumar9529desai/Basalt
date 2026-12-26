/**
 * Native Core plugins settings manager (ADR-030 §1 / ADR-0151): one row per
 * built-in plugin with a settings shortcut and a master enable switch backed
 * by `enabledPlugins` through the settings projection/host signals.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaSwitch,
  mountVanillaTooltip,
  type VanillaSwitch,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  DisposableStore,
  effect,
  signal,
} from "@workspace/utils/pure";
import {
  createSettingsRegistry,
  type SettingsRegistry,
} from "../../lib/registry";
import {
  createSettingsDataStore,
  type SettingsDataStore,
} from "../../lib/settings-data";
import {
  createSettingsModalStore,
  type SettingsModalController,
} from "../../store";
import {
  createNativeSettingGroup,
  createNativeSettingRow,
} from "../layout/nativeSettingRow";

export interface CorePluginMeta {
  id: string;
  name: string;
  description: string;
  icon: string;
}

/** First-party core plugin roster shown by the manager (spec §5.6). */
export const CORE_PLUGINS: readonly CorePluginMeta[] = Object.freeze([
  {
    id: "backlinks",
    name: "Backlinks",
    description: "Backlinks dock view and note backlinks.",
    icon: "link",
  },
  {
    id: "canvas",
    name: "Canvas",
    description: "Infinite spatial note board.",
    icon: "layout-grid",
  },
  {
    id: "command-palette",
    name: "Command palette",
    description: "Quick command launcher.",
    icon: "terminal2",
  },
  {
    id: "dailies",
    name: "Daily notes",
    description: "Daily journal note creation.",
    icon: "calendar",
  },
  {
    id: "periodic-notes",
    name: "Periodic notes",
    description: "Weekly, monthly, quarterly, and yearly notes.",
    icon: "calendar",
  },
  {
    id: "file-recovery",
    name: "File recovery",
    description: "Restore deleted notes within seven days.",
    icon: "history",
  },
  {
    id: "graph",
    name: "Graph view",
    description: "Interactive force-directed graph.",
    icon: "graph",
  },
  {
    id: "quick-switcher",
    name: "Quick switcher",
    description: "Fuzzy file search.",
    icon: "arrows-exchange",
  },
  {
    id: "templates",
    name: "Templates",
    description: "Insertable note boilerplate.",
    icon: "clipboard-list",
  },
  {
    id: "tasks",
    name: "Tasks",
    description: "Native task management.",
    icon: "checkbox",
  },
]);

interface PluginRow {
  readonly plugin: CorePluginMeta;
  readonly gearBtn: ReturnType<typeof mountVanillaButton>;
  readonly gearTooltip: VanillaTooltip;
  readonly toggle: VanillaSwitch;
}

export interface MountCorePluginsSectionOptions {
  container?: HTMLElement;
  settingsData?: SettingsDataStore;
  settingsModal?: SettingsModalController;
  registry?: SettingsRegistry;
}

export interface CorePluginsSectionHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

export function mountCorePluginsSection(
  containerEl: HTMLElement,
  options: MountCorePluginsSectionOptions = {},
): CorePluginsSectionHandle {
  const disposables = new DisposableStore();
  const root = createNativeSettingGroup();
  const rows: PluginRow[] = [];
  const ownedSettingsData = options.settingsData ? null : createSettingsDataStore();
  const settingsData = options.settingsData ?? ownedSettingsData!;
  const settingsModal =
    options.settingsModal ?? createSettingsModalStore();
  const registry = options.registry ?? createSettingsRegistry();
  if (ownedSettingsData) disposables.add(() => ownedSettingsData.dispose());
  if (!options.settingsModal) disposables.add(() => settingsModal.dispose());
  if (!options.registry) disposables.add(() => registry.dispose());
  const hostEnabled = settingsData.getSignal<Record<string, boolean>>("enabledPlugins");
  const settingsVersionSig = signal(0);
  const registryVersionSig = signal(0);

  const currentEnabled = (): Record<string, boolean> =>
    (hostEnabled ? hostEnabled.peek() : settingsData.get("enabledPlugins")) ?? {};

  const findSectionId = (pluginId: string): string | undefined =>
    registry.getEnabled().find((section) => section.pluginId === pluginId)?.id;

  for (const plugin of CORE_PLUGINS) {
    const description = document.createElement("span");
    description.className = "flex items-center gap-1.5";
    const icon = createIconSvg(plugin.icon, {
      size: 13,
      className: "shrink-0",
    });
    if (icon) description.appendChild(icon);
    description.appendChild(document.createTextNode(plugin.description));

    const row = createNativeSettingRow({
      name: plugin.name,
      descriptionContent: description,
    });

    const gearBtn = mountVanillaButton({
      type: "button",
      ariaLabel: `Open ${plugin.name} settings`,
      className:
        "inline-flex size-7 cursor-pointer items-center justify-center rounded-[12px] text-[var(--sat-text-muted)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]",
      onClick: () => {
        const sectionId = findSectionId(plugin.id);
        if (sectionId) {
          settingsModal.getState().setActiveSection(sectionId);
        }
      },
    });
    const gearIcon = createIconSvg(plugin.icon, { size: 14 });
    if (gearIcon) gearBtn.element.appendChild(gearIcon);
    const gearTooltip = mountVanillaTooltip({
      triggerEl: gearBtn.element,
      text: "Settings",
      container: options.container,
    });

    const toggle = mountVanillaSwitch({
      checked: currentEnabled()[plugin.id] !== false,
      attributes: { "aria-labelledby": row.nameId },
      onCheckedChange: (next) => {
        const enabled = currentEnabled();
        settingsData.write("enabledPlugins", { ...enabled, [plugin.id]: next });
      },
    });

    row.controlWrap.append(gearBtn.element, toggle.element);
    root.listEl.appendChild(row.element);
    rows.push({ plugin, gearBtn, gearTooltip, toggle });
  }

  const settingsUnsub = settingsData.subscribe(() => {
    settingsVersionSig.update((v) => v + 1);
  });
  disposables.add(settingsUnsub);
  const registryUnsub = registry.subscribe(() => {
    registryVersionSig.update((v) => v + 1);
  });
  disposables.add(registryUnsub);

  const renderEffect = effect(() => {
    void settingsVersionSig.get();
    void registryVersionSig.get();
    const enabled = hostEnabled
      ? hostEnabled.get()
      : settingsData.get("enabledPlugins");
    const sections = registry.getEnabled();
    for (const row of rows) {
      const section = sections.find((s) => s.pluginId === row.plugin.id);
      row.gearBtn.element.hidden = !section;
      row.gearBtn.update({
        ariaLabel: `Open ${row.plugin.name} settings`,
      });
      row.toggle.update({
        checked: enabled?.[row.plugin.id] !== false,
      });
    }
  });
  disposables.add(() => renderEffect.dispose());

  containerEl.appendChild(root.element);

  return {
    element: root.element,
    destroy() {
      disposables.dispose();
      for (const row of rows) {
        row.gearTooltip.destroy();
        row.gearBtn.destroy();
        row.toggle.destroy();
      }
      rows.length = 0;
      root.element.remove();
    },
  };
}
