import { expectSuccess, type DirectTransport, type EndpointTables } from "@workspace/platform";
import type { BootResult } from "../features/vault";
import type { IngressListen } from "../shared/app/eventIngress";
import type { WasmExportsLoader } from "../shared/session/wasmService";
import type { HostContributionServices } from "./contributions";
import type { VendorEscapeRoot } from "./vendorEscapeRoot";

export type BasaltHostState =
  | "booting"
  | "boot-error"
  | "splash"
  | "switching"
  | "active"
  | "closing";

export interface VaultSwitchSnapshot {
  readonly isSwitching: boolean;
  readonly targetVaultPath: string | null;
  readonly statusMessage: string;
  readonly errorMessage: string | null;
}

export interface BasaltHostOptions {
  readonly rootEl?: HTMLElement | null;
  readonly transport?: DirectTransport;
  readonly endpoints?: EndpointTables;
  readonly listen?: IngressListen;
  readonly switchTimeoutMs?: number;
  readonly quitTimeoutMs?: number;
  readonly devBridgeEnabled?: boolean;
  readonly wasmLoader?: WasmExportsLoader<unknown>;
  readonly reloadWindow?: () => void;
  readonly resetLayout?: () => Promise<void>;
  readonly loadVendorEscapeRoot?: (
    containerEl: HTMLElement,
  ) => Promise<VendorEscapeRoot>;
  readonly runContributions?: (
    endpoints: EndpointTables,
    services?: HostContributionServices,
  ) => void;
  readonly schedulePreloads?: () => void;
  readonly writeReport?: (payload: {
    status: string;
    note_count: number;
    timings: Record<string, number>;
  }) => Promise<unknown> | void;
}
import { flushVaultWithBarrier } from "../shared/session/flushBarrier";
import type { AppRuntime } from "./appRuntime";
import type { OverlayHost } from "./overlayHost";

export interface SwitchVaultContext {
  readonly transport: DirectTransport;
  readonly endpoints: EndpointTables;
  readonly overlayHost: OverlayHost;
  readonly switchTimeoutMs: number;
  getRuntime(): AppRuntime | null;
  setStatus(status: {
    isSwitching: boolean;
    targetVaultPath: string | null;
    statusMessage: string;
    errorMessage: string | null;
  }): void;
  detachAndDisposeRuntime(): void;
  resetHostForSwitch(): void;
  applyBootState(boot: BootResult): void;
  reloadVaultKeybindings(): void;
  activateVault(boot: BootResult): AppRuntime;
  startTreeSeed(boot: BootResult): void;
  showSplash(): Promise<void>;
  showActive(runtime: AppRuntime): Promise<void>;
  notifyStatus?(message: string | null): void;
}

/**
 * Execute the ordered vault switch sequence (ADR-0149):
 * overlay + blur → flush barrier (abort cleanly on dirty/error/timeout) →
 * fence & dispose old runtime → reset host drag/context/scopes → `set_vault` →
 * replace vault settings overlay & reload keybindings → construct/hydrate/
 * attach new runtime before paint → tree seed → hide overlay.
 */
export async function executeHostVaultSwitch(
  ctx: SwitchVaultContext,
  path: string,
  options?: { activate?: () => Promise<BootResult> },
): Promise<AppRuntime> {
  ctx.setStatus({
    isSwitching: true,
    targetVaultPath: path,
    statusMessage: "Saving workspace…",
    errorMessage: null,
  });
  ctx.overlayHost.showTransition("Saving workspace…");

  if (
    typeof document !== "undefined" &&
    document.activeElement instanceof HTMLElement
  ) {
    document.activeElement.blur();
  }

  const runtime = ctx.getRuntime();
  const barrier = await flushVaultWithBarrier(runtime, {
    timeoutMs: ctx.switchTimeoutMs,
    action: "switch vault",
  });
  if (!barrier.ok) {
    throw new Error(barrier.message);
  }

  ctx.setStatus({
    isSwitching: true,
    targetVaultPath: path,
    statusMessage: "Loading vault cache…",
    errorMessage: null,
  });
  ctx.overlayHost.updateTransition("Loading vault cache…");

  // Call Rust before disposing the active runtime or advancing transport epoch:
  // on failure Rust keeps the old session/epoch, and the renderer stays synced.
  // On success DirectTransport adopts Rust's new `(coreInstanceId, vaultEpoch)`
  // from the response frame (ADR-0153).
  const activate =
    options?.activate ??
    (async () =>
      (await ctx.endpoints.queries
        .set_vault({ path })
        .then(expectSuccess)) as unknown as BootResult);
  const boot = await activate();
  if (!boot || typeof boot !== "object" || !("vault_path" in boot)) {
    throw new Error("set_vault returned an invalid boot payload.");
  }

  runtime?.app.resetIngressEpoch("vault-switch");
  ctx.detachAndDisposeRuntime();
  ctx.overlayHost.resetForVaultSwitch();
  ctx.resetHostForSwitch();

  ctx.setStatus({
    isSwitching: true,
    targetVaultPath: path,
    statusMessage: "Hydrating workspace…",
    errorMessage: null,
  });
  ctx.overlayHost.updateTransition("Hydrating workspace…");

  ctx.applyBootState(boot);
  ctx.reloadVaultKeybindings();

  if (!boot.vault_path) {
    await ctx.showSplash();
    ctx.setStatus({
      isSwitching: false,
      targetVaultPath: null,
      statusMessage: "",
      errorMessage: null,
    });
    ctx.notifyStatus?.(null);
    throw new Error("Target vault did not activate.");
  }

  const nextRuntime = ctx.activateVault(boot);
  ctx.startTreeSeed(boot);
  await ctx.showActive(nextRuntime);

  ctx.setStatus({
    isSwitching: false,
    targetVaultPath: null,
    statusMessage: "",
    errorMessage: null,
  });
  ctx.notifyStatus?.(null);
  return nextRuntime;
}
