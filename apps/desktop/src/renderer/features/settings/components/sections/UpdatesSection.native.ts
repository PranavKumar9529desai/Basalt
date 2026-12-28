/**
 * Native Settings Updates section (spec #684 / #688): current app version,
 * app-scoped automatic update check switch, manual check button, and inline
 * state feedback driven by the host-lifetime `HostUpdateController` signal.
 * Pure Vanilla TS over `@workspace/ui` vanilla primitives, zero React.
 */
import type { HostUpdateController } from "@workspace/app-api";
import type { AppUpdateSnapshot } from "@workspace/platform";
import {
  mountVanillaButton,
  mountVanillaProgress,
  mountVanillaSwitch,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { bindShow } from "@workspace/ui/lib/dom-signals";
import {
  DisposableStore,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import { AUTO_CHECK_UPDATES_SPEC } from "../../lib/specs/general";
import {
  createNativeSettingGroup,
  createNativeSettingRow,
} from "../layout/nativeSettingRow";

const SECONDARY_BUTTON_CLASS =
  "inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--sat-layout-border-subtle)] bg-transparent px-2.5 sat-type-compact font-medium text-[var(--sat-text-primary)] transition-colors hover:bg-[var(--sat-wash-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--sat-control-focus-ring)] disabled:cursor-default disabled:opacity-60";
const PRIMARY_BUTTON_CLASS =
  "inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-transparent bg-[var(--sat-accent-primary)] px-2.5 sat-type-compact font-medium text-[var(--sat-text-on-accent)] transition-colors hover:bg-[var(--sat-accent-strong)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--sat-control-focus-ring)] disabled:cursor-default disabled:opacity-60";
const STATUS_TEXT_CLASS =
  "sat-type-compact leading-relaxed text-[var(--sat-text-secondary)]";
const UPDATE_SEARCH_TEXT = [
  "updates",
  "current version",
  "check for updates",
  "automatically",
  "github releases",
  "download update",
  "install",
  "restart",
  "up to date",
].join(" ");

function formatVersion(version: string | null | undefined): string {
  const raw = (version ?? "").trim();
  if (!raw) return "";
  return raw.startsWith("v") ? raw : `v${raw}`;
}

function clampProgress(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function updatesMatchQuery(query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return UPDATE_SEARCH_TEXT.includes(q);
}

export interface MountUpdatesSectionOptions {
  readonly controller: HostUpdateController;
  readonly query?: ReadonlySignal<string>;
}

export interface UpdatesSectionHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

interface StatusView {
  readonly message: string;
  readonly error: boolean;
  readonly checking: boolean;
  readonly downloading: boolean;
  readonly progress: number;
  readonly showPrimary: boolean;
  readonly primaryLabel: string;
}

function describeStatus(
  snapshot: AppUpdateSnapshot,
  manualChecked: boolean,
): StatusView {
  const status = snapshot.status;
  const version = formatVersion(snapshot.availableVersion);
  const progress = clampProgress(snapshot.progress);
  const base = {
    error: false,
    checking: status === "checking",
    downloading: status === "downloading",
    progress,
    showPrimary: false,
    primaryLabel: "",
  } as const;
  switch (status) {
    case "checking":
      return { ...base, message: "Checking for updates…" };
    case "available":
      return {
        ...base,
        message: version ? `Update ${version} available` : "Update available",
        showPrimary: true,
        primaryLabel: snapshot.canAutoInstall
          ? "Download update"
          : "Download release",
      };
    case "downloading":
      return { ...base, message: "Downloading update…" };
    case "downloaded":
      return {
        ...base,
        message: version
          ? `Update ${version} ready to install`
          : "Update ready to install",
        showPrimary: true,
        primaryLabel: "Restart to update",
      };
    case "error":
      return {
        ...base,
        message:
          snapshot.error?.trim() ||
          "Could not check for updates. Check your connection and try again.",
        error: true,
      };
    case "idle":
    default:
      return {
        ...base,
        message: manualChecked ? "Basalt is up to date" : "",
      };
  }
}

export function mountUpdatesSection(
  containerEl: HTMLElement,
  options: MountUpdatesSectionOptions,
): UpdatesSectionHandle {
  const disposables = new DisposableStore();
  const controller = options.controller;
  const group = createNativeSettingGroup({ heading: "Updates" });

  const versionRow = createNativeSettingRow({
    name: "Current version",
    description: "Basalt version installed on this device.",
  });
  const versionEl = document.createElement("span");
  versionEl.setAttribute("data-basalt-update-current-version", "");
  versionEl.className =
    "sat-type-body tabular-nums text-[var(--sat-text-secondary)]";
  versionRow.controlWrap.appendChild(versionEl);
  group.listEl.appendChild(versionRow.element);

  const autoRow = createNativeSettingRow({
    name: AUTO_CHECK_UPDATES_SPEC.name,
    description: AUTO_CHECK_UPDATES_SPEC.description,
  });
  autoRow.element.dataset.settingKey = AUTO_CHECK_UPDATES_SPEC.key ?? "";
  const autoSwitch = mountVanillaSwitch({
    checked: controller.state.get().autoCheckUpdates,
    attributes: {
      "aria-labelledby": autoRow.nameId,
      "data-basalt-update-auto-check": "",
    },
    onCheckedChange: (checked) => {
      autoSwitch.update({ checked });
      void controller.setAutoCheckUpdates(checked).catch(() => undefined);
    },
  });
  disposables.add(() => autoSwitch.destroy());
  autoRow.controlWrap.appendChild(autoSwitch.element);
  group.listEl.appendChild(autoRow.element);

  const checkRow = createNativeSettingRow({
    name: "Check for updates",
    description: "Look for a newer Basalt release on GitHub.",
  });
  let manualChecked = false;
  let seenChecking = false;
  const checkButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Check for updates",
    className: SECONDARY_BUTTON_CLASS,
    attributes: { "data-basalt-update-check": "" },
    onClick: () => {
      manualChecked = true;
      void controller.checkNow().catch(() => undefined);
    },
  });
  checkButton.element.textContent = "Check for updates";
  disposables.add(() => checkButton.destroy());
  checkRow.controlWrap.appendChild(checkButton.element);
  group.listEl.appendChild(checkRow.element);

  const statusRow = document.createElement("div");
  statusRow.setAttribute("data-basalt-update-status", "");
  statusRow.setAttribute("aria-live", "polite");
  statusRow.className = "flex flex-col gap-2 px-4 py-3.5";
  statusRow.hidden = true;

  const statusLine = document.createElement("div");
  statusLine.className =
    "flex flex-wrap items-center justify-between gap-2";
  const statusTextEl = document.createElement("span");
  statusTextEl.setAttribute("data-basalt-update-status-text", "");
  statusTextEl.className = STATUS_TEXT_CLASS;
  const primaryButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Update action",
    className: PRIMARY_BUTTON_CLASS,
    attributes: { "data-basalt-update-primary": "" },
    onClick: () => {
      const snapshot = controller.getState();
      if (snapshot.status === "downloaded" || !snapshot.canAutoInstall) {
        void controller.installOrOpenRelease().catch(() => undefined);
        return;
      }
      void controller.download().catch(() => undefined);
    },
  });
  primaryButton.element.hidden = true;
  disposables.add(() => primaryButton.destroy());
  statusLine.append(statusTextEl, primaryButton.element);
  statusRow.appendChild(statusLine);

  const progressHost = document.createElement("div");
  progressHost.setAttribute("data-basalt-update-progress-host", "");
  progressHost.className = "flex flex-col gap-1.5";
  progressHost.hidden = true;
  const progressHeader = document.createElement("div");
  progressHeader.className = "flex items-center justify-end";
  const progressPercent = document.createElement("span");
  progressPercent.setAttribute("data-basalt-update-percent", "");
  progressPercent.className =
    "sat-type-compact tabular-nums text-[var(--sat-text-muted)]";
  progressPercent.textContent = "0%";
  progressHeader.appendChild(progressPercent);
  const progress = mountVanillaProgress({
    value: 0,
    min: 0,
    max: 100,
    ariaLabel: "Update download progress",
    className: "flex w-full flex-col gap-1",
    trackClassName:
      "h-1.5 w-full overflow-hidden rounded-[6px] bg-[var(--sat-surface-3)]",
    indicatorClassName:
      "h-full rounded-[6px] bg-[var(--sat-accent-primary)] transition-[width] duration-150 ease-out motion-reduce:transition-none",
    attributes: { "data-basalt-update-progress": "" },
  });
  disposables.add(() => progress.destroy());
  progressHost.append(progressHeader, progress.element);
  statusRow.appendChild(progressHost);
  group.listEl.appendChild(statusRow);

  const render = (): void => {
    const snapshot = controller.state.get();
    if (snapshot.status === "checking") seenChecking = true;
    versionEl.textContent = formatVersion(snapshot.currentVersion) || "Unknown";
    autoSwitch.update({ checked: snapshot.autoCheckUpdates });
    const view = describeStatus(snapshot, manualChecked || seenChecking);
    const visible = view.message.length > 0 || view.showPrimary || view.downloading;

    statusRow.hidden = !visible;
    statusRow.setAttribute("aria-busy", view.checking ? "true" : "false");
    statusTextEl.textContent = view.message;
    statusTextEl.className = view.error
      ? "sat-type-compact leading-relaxed text-[var(--sat-accent-red)]"
      : STATUS_TEXT_CLASS;
    if (view.error) {
      statusTextEl.setAttribute("role", "alert");
      statusTextEl.setAttribute("data-basalt-update-error", "");
    } else {
      statusTextEl.removeAttribute("role");
      statusTextEl.removeAttribute("data-basalt-update-error");
    }

    checkButton.update({
      ariaLabel: view.checking ? "Checking for updates…" : "Check for updates",
      disabled: view.checking,
      className: SECONDARY_BUTTON_CLASS,
      attributes: {
        "data-basalt-update-check": "",
        ...(view.checking ? { "aria-busy": "true" } : {}),
      },
    });
    checkButton.element.textContent = view.checking
      ? "Checking…"
      : "Check for updates";

    primaryButton.update({
      ariaLabel: view.primaryLabel || "Update action",
      className: PRIMARY_BUTTON_CLASS,
      attributes: { "data-basalt-update-primary": "" },
    });
    primaryButton.element.textContent = view.primaryLabel;
    primaryButton.element.hidden = !view.showPrimary;

    progressHost.hidden = !view.downloading;
    if (view.downloading) {
      progress.update({ value: view.progress });
      progressPercent.textContent = `${Math.round(view.progress)}%`;
    }
  };

  disposables.add(controller.state.subscribe(() => render()));
  if (options.query) {
    const query = options.query;
    bindShow(
      group.element,
      () => updatesMatchQuery(query.get()),
      disposables,
    );
  }
  render();
  containerEl.appendChild(group.element);

  return {
    element: group.element,
    destroy() {
      disposables.dispose();
      group.element.remove();
    },
  };
}
