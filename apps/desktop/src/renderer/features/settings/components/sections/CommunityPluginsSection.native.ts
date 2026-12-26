/**
 * Native Community plugins manager (T12 / ADR-0151): plugin roster fed by the
 * shared provider bridge signal, loading/error/empty states, capability
 * badges, and enable toggles backed by the plugin host client.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaSwitch,
  type VanillaSwitch,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  bindKeyedList,
  bindShow,
  bindText,
} from "@workspace/ui/lib/dom-signals";
import {
  DisposableStore,
  effect,
  signal,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import type { PluginInfo, PluginStatus } from "../../../plugins/types";
import type { CommunityPluginRoster } from "../../lib/communityPluginContext";
import {
  createNativeSettingGroup,
  createNativeSettingRow,
  type NativeSettingRowHandle,
} from "../layout/nativeSettingRow";

export interface MountCommunityPluginsSectionOptions {
  roster?: ReadonlySignal<CommunityPluginRoster | null>;
  container?: HTMLElement;
}

export interface CommunityPluginsSectionHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

interface PluginRowRecord {
  readonly row: NativeSettingRowHandle;
  readonly versionEl: HTMLSpanElement;
  readonly statusEl: HTMLSpanElement;
  readonly reasonEl: HTMLSpanElement;
  readonly capabilitiesEl: HTMLDivElement;
  readonly toggle: VanillaSwitch;
  pluginId: string;
  capabilitiesKey: string;
}

const REFRESH_BTN_CLASS =
  "flex items-center gap-1.5 sat-type-compact h-7 px-2.5 rounded-[6px] border border-[var(--sat-layout-border)] bg-transparent text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)] cursor-pointer disabled:pointer-events-none disabled:opacity-50";

const BADGE_BASE =
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 sat-type-label";

function statusPresentation(status: PluginStatus): {
  text: string;
  className: string;
} {
  if (status.kind === "loaded") {
    return {
      text: "Loaded",
      className: `${BADGE_BASE} border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] text-[var(--sat-state-success)]`,
    };
  }
  if (status.kind === "failed") {
    return {
      text: "Failed",
      className: `${BADGE_BASE} border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] text-[var(--sat-state-danger)]`,
    };
  }
  return {
    text: "Disabled",
    className: `${BADGE_BASE} border-[var(--sat-layout-border)] text-[var(--sat-text-muted)]`,
  };
}

export function mountCommunityPluginsSection(
  containerEl: HTMLElement,
  options: MountCommunityPluginsSectionOptions = {},
): CommunityPluginsSectionHandle {
  const disposables = new DisposableStore();
  const rosterSig =
    options.roster ?? signal<CommunityPluginRoster | null>(null);
  const pluginsSig = signal<readonly PluginInfo[]>([]);
  const loadingSig = signal(false);
  const errorSig = signal<string | null>(null);
  let requestedLoad = false;

  const root = document.createElement("div");
  root.className = "flex flex-col gap-3";

  const loadingEl = document.createElement("p");
  loadingEl.className = "sat-type-compact text-[var(--sat-text-muted)]";
  loadingEl.textContent = "Loading community plugins…";
  bindShow(
    loadingEl,
    () => loadingSig.get() && pluginsSig.get().length === 0,
    disposables,
  );

  const createReloadButton = (label: string, iconSize: number) => {
    const button = mountVanillaButton({
      type: "button",
      className: REFRESH_BTN_CLASS,
      onClick: () => {
        const roster = rosterSig.peek();
        if (roster) void roster.loadPlugins();
      },
    });
    const icon = createIconSvg("refresh", { size: iconSize });
    if (icon) button.element.appendChild(icon);
    const text = document.createElement("span");
    text.textContent = label;
    button.element.appendChild(text);
    return { button, icon };
  };

  const emptyWrap = document.createElement("div");
  emptyWrap.className = "flex flex-col gap-3";
  const emptyText = document.createElement("p");
  emptyText.className =
    "sat-type-compact leading-relaxed text-[var(--sat-text-muted)]";
  emptyText.textContent =
    "No community plugins installed. Place plugin directories in `.basalt/plugins/`.";
  const reloadEmpty = createReloadButton("Reload plugins", 14);
  const emptyBtnWrap = document.createElement("div");
  emptyBtnWrap.appendChild(reloadEmpty.button.element);
  emptyWrap.append(emptyText, emptyBtnWrap);
  bindShow(
    emptyWrap,
    () => pluginsSig.get().length === 0 && !loadingSig.get(),
    disposables,
  );

  const contentWrap = document.createElement("div");
  contentWrap.className = "flex flex-col gap-3";
  const header = document.createElement("div");
  header.className = "flex items-center justify-between pb-1";
  const countEl = document.createElement("span");
  countEl.className = "sat-type-compact tabular-nums text-[var(--sat-text-muted)]";
  bindText(
    countEl,
    () => {
      const count = pluginsSig.get().length;
      return `${count} plugin${count === 1 ? "" : "s"} installed`;
    },
    disposables,
  );
  const reloadList = createReloadButton("Reload", 13);
  header.append(countEl, reloadList.button.element);

  const errorEl = document.createElement("p");
  errorEl.className = "sat-type-compact text-[var(--sat-state-danger)]";
  bindShow(errorEl, () => Boolean(errorSig.get()), disposables);
  bindText(errorEl, () => errorSig.get() ?? "", disposables);

  const group = createNativeSettingGroup();
  contentWrap.append(header, errorEl, group.element);
  bindShow(
    contentWrap,
    () => pluginsSig.get().length > 0,
    disposables,
  );

  root.append(loadingEl, emptyWrap, contentWrap);

  const records = new Map<HTMLElement, PluginRowRecord>();

  const createRow = (): HTMLDivElement => {
    const versionEl = document.createElement("span");
    versionEl.className = "sat-type-compact text-[var(--sat-text-muted)]";
    const statusEl = document.createElement("span");
    statusEl.dataset.slot = "badge";
    const meta = document.createElement("span");
    meta.className = "flex items-center gap-2";
    meta.append(versionEl, statusEl);

    const reasonEl = document.createElement("span");
    reasonEl.className =
      "sat-type-compact text-[var(--sat-state-danger)]";

    const capabilitiesEl = document.createElement("div");
    capabilitiesEl.className = "flex flex-wrap items-center gap-1 pt-0.5";

    const description = document.createElement("div");
    description.className = "flex flex-col gap-1.5";
    description.append(meta, reasonEl, capabilitiesEl);

    const row = createNativeSettingRow({
      name: "",
      descriptionContent: description,
    });
    let record!: PluginRowRecord;
    const toggle = mountVanillaSwitch({
      checked: false,
      attributes: { "aria-labelledby": row.nameId },
      onCheckedChange: (next) => {
        const roster = rosterSig.peek();
        if (roster && record.pluginId) {
          void roster.togglePlugin(record.pluginId, next);
        }
      },
    });
    row.controlWrap.appendChild(toggle.element);
    record = {
      row,
      versionEl,
      statusEl,
      reasonEl,
      capabilitiesEl,
      toggle,
      pluginId: "",
      capabilitiesKey: "",
    };
    records.set(row.element, record);
    return row.element;
  };

  const updateRow = (el: HTMLElement, plugin: PluginInfo) => {
    const record = records.get(el);
    if (!record) return;
    record.pluginId = plugin.id;
    if (record.row.nameEl.textContent !== plugin.name) {
      record.row.nameEl.textContent = plugin.name;
    }
    record.versionEl.textContent = `v${plugin.version}`;
    const status = statusPresentation(plugin.status);
    record.statusEl.className = status.className;
    record.statusEl.textContent = status.text;
    const failed = plugin.status.kind === "failed";
    record.reasonEl.hidden = !failed;
    record.reasonEl.textContent =
      plugin.status.kind === "failed" ? plugin.status.reason : "";

    const capKey = plugin.capabilities.join("\u0000");
    if (capKey !== record.capabilitiesKey) {
      record.capabilitiesKey = capKey;
      record.capabilitiesEl.replaceChildren();
      if (plugin.capabilities.length > 0) {
        const label = document.createElement("span");
        label.className = "sat-type-label text-[var(--sat-text-muted)]";
        label.textContent = "Capabilities:";
        record.capabilitiesEl.appendChild(label);
        for (const capability of plugin.capabilities) {
          const badge = document.createElement("span");
          badge.dataset.slot = "badge";
          badge.className =
            "inline-flex items-center gap-1 rounded-full border border-[var(--sat-layout-border)] px-1.5 py-0 font-mono sat-type-micro text-[var(--sat-text-muted)]";
          badge.textContent = capability;
          record.capabilitiesEl.appendChild(badge);
        }
      }
    }
    record.toggle.update({ checked: plugin.status.kind === "loaded" });
  };

  const destroyRow = (el: HTMLElement) => {
    const record = records.get(el);
    if (!record) return;
    record.toggle.destroy();
    records.delete(el);
  };

  bindKeyedList(group.listEl, pluginsSig, {
    key: (plugin) => plugin.id,
    create: (plugin) => {
      const el = createRow();
      updateRow(el, plugin);
      return el;
    },
    update: (node, plugin) => updateRow(node as HTMLElement, plugin),
    destroy: (node) => destroyRow(node as HTMLElement),
    disposables,
  });

  const syncEffect = effect(() => {
    const roster = rosterSig.get();
    if (!roster) {
      pluginsSig.set([]);
      loadingSig.set(false);
      errorSig.set(null);
      return;
    }
    if (!requestedLoad) {
      requestedLoad = true;
      void roster.loadPlugins();
    }
    pluginsSig.set(roster.plugins);
    loadingSig.set(roster.isLoading);
    errorSig.set(roster.error);
  });
  disposables.add(() => syncEffect.dispose());

  const loadingUiEffect = effect(() => {
    const loading = loadingSig.get();
    for (const entry of [reloadEmpty, reloadList]) {
      entry.button.update({ disabled: loading });
      entry.icon?.classList.toggle("animate-spin", loading);
    }
  });
  disposables.add(() => loadingUiEffect.dispose());

  containerEl.appendChild(root);

  return {
    element: root,
    destroy() {
      disposables.dispose();
      for (const record of records.values()) record.toggle.destroy();
      records.clear();
      reloadEmpty.button.destroy();
      reloadList.button.destroy();
      root.remove();
    },
  };
}
