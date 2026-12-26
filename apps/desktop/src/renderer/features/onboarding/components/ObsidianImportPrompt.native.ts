import {
  mountObsidianImportToast,
  type ObsidianImportToastHandle,
} from "@workspace/ui/components/obsidian-import-toast";

import {
  createObsidianImportTrigger,
  type ObsidianImportTriggerHandle,
} from "../hooks/useObsidianImport.native";
import {
  createOnboardingPresentation,
  type OnboardingPresentation,
} from "../store";
import type { AppliedSettingsReport } from "../types";

export interface ObsidianImportPromptOptions {
  vaultPath: string | undefined;
  ready: boolean;
  indexingSettled: boolean;
  onApplied: (report: AppliedSettingsReport) => void;
  container?: HTMLElement;
  onboarding?: OnboardingPresentation;
}

export interface ObsidianImportPromptHandle {
  update(next: Partial<ObsidianImportPromptOptions>): void;
  destroy(): void;
}

/**
 * Native Obsidian settings-import prompt (ADR-0151): watches the onboarding
 * store and mounts the native import toast only while a pending plan exists.
 */
export function mountObsidianImportPrompt(
  initial: ObsidianImportPromptOptions,
): ObsidianImportPromptHandle {
  let options: ObsidianImportPromptOptions = { ...initial };
  const onboarding = options.onboarding ?? createOnboardingPresentation();
  const store = onboarding.store;
  let destroyed = false;
  let host: HTMLOutputElement | null = null;
  let toast: ObsidianImportToastHandle | null = null;

  const trigger: ObsidianImportTriggerHandle = createObsidianImportTrigger({
    vaultPath: options.vaultPath,
    ready: options.ready,
    indexingSettled: options.indexingSettled,
    onApplied: (report) => options.onApplied(report),
    onboarding,
    store,
  });

  const detachToast = (): void => {
    toast?.destroy();
    toast = null;
    host?.remove();
    host = null;
  };

  const render = (): void => {
    if (destroyed) return;
    const state = store.getState();
    const status = state.status;
    if (!status || status.state !== "pending") {
      detachToast();
      return;
    }
    const target = options.container ?? document.body;
    if (!host || !toast) {
      host = document.createElement("output");
      target.appendChild(host);
      toast = mountObsidianImportToast(host, {
        appSettings: 0,
        vaultSettings: 0,
        conflicts: 0,
        readyKeys: [],
        conflictKeys: [],
        dontAskAgain: false,
        onDontAskAgainChange: (checked) => trigger.setDontAskAgain(checked),
        onApply: () => trigger.apply(),
        onNotNow: () => trigger.notNow(),
      });
    } else if (host.parentElement !== target) {
      target.appendChild(host);
    }
    const readyKeys = status.plan.entries
      .filter((entry) => entry.status === "ready")
      .map((entry) => entry.key);
    const conflictKeys = status.plan.entries
      .filter((entry) => entry.status === "conflict")
      .map((entry) => entry.key);
    toast.update({
      appSettings: status.plan.counts.app_settings,
      vaultSettings: status.plan.counts.vault_settings,
      conflicts: status.plan.counts.conflicts,
      readyKeys,
      conflictKeys,
      dontAskAgain: state.dontAskAgain,
      busy: state.busy,
      error: state.error,
      onDontAskAgainChange: (checked) => trigger.setDontAskAgain(checked),
      onApply: () => trigger.apply(),
      onNotNow: () => trigger.notNow(),
    });
  };

  const unsubscribe = store.subscribe(render);
  render();

  return {
    update(next) {
      if (destroyed) return;
      options = { ...options, ...next };
      trigger.update({
        vaultPath: options.vaultPath,
        ready: options.ready,
        indexingSettled: options.indexingSettled,
        onApplied: (report) => options.onApplied(report),
      });
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      trigger.destroy();
      detachToast();
      if (!options.onboarding) onboarding.dispose();
    },
  };
}
