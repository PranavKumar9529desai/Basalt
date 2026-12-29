import type { CommandService } from "@workspace/commands/pure";
import type { CommandContributionHost, KeybindingService, ScopeManager } from "@workspace/keybindings/pure";
import { createEndpointTables, expectSuccess, listen as platformListen, type DirectTransport, type EndpointTables } from "@workspace/platform";
import { SETTINGS_DEFAULTS } from "../../../../../packages/platform/src/generated/settings-schema.generated";
import { DisposableStore, signal, type ReadonlySignal } from "@workspace/utils/pure";
import type { BootResult } from "../features/vault";
import { EventBus } from "../shared/app/EventBus";
import { SettingsClient } from "../shared/app/SettingsClient";
import type { IngressListen } from "../shared/app/eventIngress";
import type { HostDevBridge } from "../shared/dev";
import type { FileDragService } from "../shared/file-dnd/fileDragService";
import type { ClipboardService } from "../shared/services/clipboardService";
import { consumeEarlyIpcHandoff, getOrCreateBootTransport } from "../shared/session/bootTransport";
import { DEFAULT_VAULT_SWITCH_TIMEOUT_MS, flushVaultWithBarrier } from "../shared/session/flushBarrier";
import { clearActiveBasaltHost, setActiveBasaltHost, type ActiveBasaltHost } from "../shared/session/hostRef";
import { resetWorkspaceLayout } from "../shared/session/resetWorkspaceLayout";
import type { WasmRuntimeService } from "../shared/session/wasmService";
import type { AppRuntime } from "./appRuntime";
import { createHostServices, type HostServices } from "./hostServices";
import type { HostContributionServices } from "./contributions";
import { scheduleDeferredPreloads } from "./deferred";
import { createWorkspaceFrameElements, recordBootTtiPaint } from "./hostDom";
import type { HostChromeController } from "./hostChrome";
import { UpdateController } from "./updateController";
import type { CreateVaultDialogController, SplashMutableState } from "./hostSplash";
import { startThemeSync } from "../shared/session/themeSync";
import { executeHostVaultSwitch, type BasaltHostOptions, type BasaltHostState, type VaultSwitchSnapshot } from "./hostSwitch";
import { OverlayHost, shouldDeferEscapeToNestedSdkPopup } from "./overlayHost";
import type { VendorEscapeRoot } from "./vendorEscapeRoot";
import { ttiMark } from "./tti";

type HostVaultModule = typeof import("./hostVaultLoader");

export type { BasaltHostOptions, BasaltHostState, VaultSwitchSnapshot };

const DEFAULT_QUIT_TIMEOUT_MS = 1500;
const LAST_VAULT_HINT_KEY = "basalt:last-vault-hint";

/**
 * Single app-lifetime imperative host (ADR-0149 / ADR-0151 / ADR-0153).
 * Owns transport + endpoints, event bus, settings overlay with per-key
 * signals, factory command/keybinding/scope instances, lazy WASM runtime,
 * `HostDevBridge`, clipboard, file-drag, global keydown listener, theme sync,
 * `OverlayHost`, switch/quit flush barrier, and the lazily loaded vendor
 * escape root. First-party chrome, views, and overlays are native DOM.
 */
export class BasaltHost implements ActiveBasaltHost {
  readonly store = new DisposableStore();
  readonly events = new EventBus();
  readonly directTransport: DirectTransport;
  readonly endpoints: EndpointTables;
  readonly settings: SettingsClient;
  readonly services: HostServices;
  readonly overlayHost: OverlayHost;
  readonly updates: UpdateController;
  get commands(): CommandService { return this.services.commands; }
  get scopeManager(): ScopeManager { return this.services.scopeManager; }
  get keymap(): KeybindingService { return this.services.keymap; }
  get coreContributions(): CommandContributionHost { return this.services.coreContributions; }
  get wasm(): WasmRuntimeService<unknown> { return this.services.wasm; }
  get devBridge(): HostDevBridge { return this.services.devBridge; }
  get clipboard(): ClipboardService & { dispose(): void } { return this.services.clipboard; }
  get fileDrag(): FileDragService { return this.services.fileDrag; }

  private readonly stateSignal = signal<BasaltHostState>("booting");

  readonly state: ReadonlySignal<BasaltHostState> = this.stateSignal;
  readonly switchState: ReadonlySignal<VaultSwitchSnapshot> = {
    get: () => this.getSwitchSnapshot(), peek: () => this.getSwitchSnapshot(),
    subscribe: (listener) => {
      let prev: VaultSwitchSnapshot | undefined = this.getSwitchSnapshot();
      return this.subscribeSwitchState((next) => { const p = prev; prev = next; listener(next, p); });
    },
  };

  private readonly rootEl: HTMLElement | null; private readonly listen: IngressListen;
  private readonly switchTimeoutMs: number; private readonly quitTimeoutMs: number;
  private readonly reloadWindow: () => void; private readonly resetLayout: () => Promise<void>;
  private readonly runContributionsOverride?: (endpoints: EndpointTables, services?: HostContributionServices) => void;
  private readonly loadVendorEscapeRoot: (containerEl: HTMLElement) => Promise<VendorEscapeRoot>;
  private readonly schedulePreloads: () => void; private readonly writeReport: NonNullable<BasaltHostOptions["writeReport"]>;
  private vaultMod: HostVaultModule | null = null; private vaultModPromise: Promise<HostVaultModule> | null = null;
  private vaultBridgesWired = false; private vendorRootEl: HTMLDivElement | null = null;
  private vendorEscapeRoot: VendorEscapeRoot | null = null; private vendorEscapePromise: Promise<VendorEscapeRoot> | null = null;

  private activeRuntime: AppRuntime | null = null;
  private workspaceFrameEl: HTMLDivElement | null = null;
  private workspaceCaptionSlotEl: HTMLDivElement | null = null;
  private workspaceHostEl: HTMLDivElement | null = null;
  private chrome: HostChromeController | null = null;
  private splashState: SplashMutableState | null = null;
  private createVaultDialog: CreateVaultDialogController | null = null;
  private contributionsRan = false; private contributionsPromise: Promise<void> | null = null;
  private phaseBGeneration = 0; private phaseBRafId: number | null = null;
  private phaseBTimerId: ReturnType<typeof setTimeout> | null = null; private pendingPhaseB: (() => void) | null = null;
  private ttiCleanup: (() => void) | null = null;
  private disposed = false;

  constructor(options: BasaltHostOptions = {}) {
    this.rootEl = options.rootEl !== undefined ? options.rootEl : typeof document !== "undefined" ? document.getElementById("root") : null;
    this.directTransport = options.transport ?? getOrCreateBootTransport();
    this.endpoints = options.endpoints ?? createEndpointTables(this.directTransport);
    this.settings = new SettingsClient(this.directTransport, this.events, {}, SETTINGS_DEFAULTS as Record<string, unknown>);
    this.services = createHostServices({
      getEndpoints: () => this.endpoints,
      devBridgeEnabled: options.devBridgeEnabled,
      wasmLoader: options.wasmLoader,
    });
    this.overlayHost = new OverlayHost(this.rootEl, { keymap: this.services.keymap });
    this.listen = options.listen ?? platformListen;
    this.updates = new UpdateController({ endpoints: this.endpoints, settings: this.settings, listen: this.listen });
    this.store.add(this.updates);
    void this.updates.start();
    this.switchTimeoutMs = options.switchTimeoutMs ?? DEFAULT_VAULT_SWITCH_TIMEOUT_MS;
    this.quitTimeoutMs = options.quitTimeoutMs ?? DEFAULT_QUIT_TIMEOUT_MS;
    this.reloadWindow = options.reloadWindow ?? (() => window.location.reload());
    this.resetLayout = options.resetLayout ?? resetWorkspaceLayout;
    this.loadVendorEscapeRoot = options.loadVendorEscapeRoot ?? (async (containerEl) => (await import("./vendorEscapeRoot")).createVendorEscapeRoot({ rootEl: containerEl }));
    this.runContributionsOverride = options.runContributions;
    this.schedulePreloads = options.schedulePreloads ?? scheduleDeferredPreloads;
    this.writeReport = options.writeReport ?? ((payload) => import("../shared/benchmarks/tti/report").then((m) => m.writeTtiReport(payload)));
    setActiveBasaltHost(this);
    this.store.add(() => clearActiveBasaltHost(this));
    this.store.add(startThemeSync(this.settings));
    if (typeof window !== "undefined") {
      this.store.addEventListener(window, "keydown", (e) => {
        if (this.stateSignal.get() === "splash") return;
        this.flushPendingPhaseB();
        const ke = e as KeyboardEvent;
        if (ke.key === "Escape" && shouldDeferEscapeToNestedSdkPopup(ke)) return;
        if (this.keymap.handleKeydown(ke)) return;
        const p = this.contributionsPromise;
        if (p) void p.then(() => { if (!this.disposed && this.stateSignal.get() !== "splash") this.keymap.handleKeydown(ke); });
      }, { capture: true });
    }
    this.store.add(this.listen<void>("app://request-close", () => void this.requestClose()));
  }

  get runtime(): AppRuntime | null { return this.activeRuntime; }
  get app(): AppRuntime | null { return this.activeRuntime; }

  private snapshotOf(s: VaultSwitchSnapshot): VaultSwitchSnapshot {
    return { isSwitching: s.isSwitching, targetVaultPath: s.targetVaultPath, statusMessage: s.statusMessage, errorMessage: s.errorMessage };
  }
  getSwitchSnapshot(): VaultSwitchSnapshot { return this.snapshotOf(this.services.presentation.vaultSwitch.getState()); }
  subscribeSwitchState(listener: (snapshot: VaultSwitchSnapshot) => void): () => void {
    return this.services.presentation.vaultSwitch.subscribe((s) => listener(this.snapshotOf(s)));
  }
  dismissSwitchError(): void {
    const store = this.services.presentation.vaultSwitch;
    if (store.getState().errorMessage !== null) store.setState({ errorMessage: null });
  }

  private runContributionsOnce(mod: HostVaultModule): void {
    if (this.contributionsRan) return;
    this.contributionsRan = true;
    const services = { commands: this.commands, keymap: this.keymap, contributions: this.services.contributionHost };
    if (this.runContributionsOverride) {
      this.runContributionsOverride(this.endpoints, services);
      return;
    }
    this.contributionsPromise = mod.loadBootContributionsModule()
      .then((m) => { if (!this.disposed) m.runBootContributions(this.endpoints, services); })
      .finally(() => { this.contributionsPromise = null; });
  }
  private hasReturningVaultHint(): boolean { try { return typeof window !== "undefined" && window.localStorage?.getItem(LAST_VAULT_HINT_KEY) === "1"; } catch { return false; } }
  private setReturningVaultHint(hasVault: boolean): void { try { if (typeof window === "undefined") return; if (hasVault) window.localStorage?.setItem(LAST_VAULT_HINT_KEY, "1"); else window.localStorage?.removeItem(LAST_VAULT_HINT_KEY); } catch { /* ignore storage errors */ } }
  private async loadVaultModule(): Promise<HostVaultModule> {
    if (this.vaultMod) return this.vaultMod;
    this.vaultModPromise ??= import("./hostVaultLoader");
    const mod = await this.vaultModPromise;
    this.vaultMod = mod;
    if (!this.disposed && !this.vaultBridgesWired) {
      this.vaultBridgesWired = true;
      this.store.add(
        mod.registerVaultOverlayReset(
          this.overlayHost,
          () => this.activeRuntime?.app.presentation ?? null,
        ),
      );
    }
    return mod;
  }
  async boot(): Promise<BootResult | null> {
    if (this.disposed) return null;
    this.stateSignal.set("booting");
    this.overlayHost.hideBootError();
    ttiMark("loader_start");
    this.vaultMod?.resetVaultTreeStore(this.activeRuntime?.app.presentation ?? null);
    const early = consumeEarlyIpcHandoff<BootResult>();
    const fetchBoot = (): Promise<BootResult> => this.endpoints.queries.boot().then(expectSuccess).then((raw) => raw as unknown as BootResult);
    if (this.hasReturningVaultHint()) void this.loadVaultModule().catch(() => {});
    let bootResult: BootResult;
    try {
      bootResult = await (early?.bootPromise ? early.bootPromise.then((res) => res ?? fetchBoot()) : fetchBoot());
    } catch (error) {
      this.enterBootError(error);
      throw error;
    }
    if (this.disposed) return null;
    ttiMark("boot_resolved");
    try {
      if (typeof document !== "undefined") document.getElementById("startup-splash")?.remove();
      if (!bootResult.vault_path) {
        this.setReturningVaultHint(false);
        this.settings.replaceVaultOverlay(bootResult.settings, bootResult.vault_settings);
        this.detachAndDisposeRuntime();
        this.overlayHost.resetForVaultSwitch();
        this.services.resetForVaultSwitch();
        await this.enterSplash();
      } else {
        this.setReturningVaultHint(true);
        const mod = await this.loadVaultModule();
        if (this.disposed) return null;
        mod.applyBootHostState(bootResult, this.settings, this.endpoints);
        this.activateVaultFromBoot(mod, bootResult);
        this.startTreeSeed(mod, bootResult, early?.treePromise);
        this.stateSignal.set("active");
        this.recordTtiPaint(bootResult);
        return bootResult;
      }
      this.recordTtiPaint(bootResult);
      return bootResult;
    } catch (error) {
      this.detachAndDisposeRuntime();
      this.enterBootError(error);
      throw error;
    }
  }

  private async runGuardedVaultSwitch(
    targetPath: string,
    activate?: () => Promise<BootResult>,
  ): Promise<AppRuntime> {
    if (this.disposed) {
      throw new Error("Cannot switch vault: host is disposed.");
    }
    const currentState = this.stateSignal.get();
    if (currentState === "switching" || currentState === "closing") {
      throw new Error("Vault switch already in progress.");
    }

    const previousState = currentState;
    this.cancelPendingPhaseB();
    this.stateSignal.set("switching");
    try {
      const mod = await this.loadVaultModule();
      this.runContributionsOnce(mod);
      return await executeHostVaultSwitch(
        {
          transport: this.directTransport, endpoints: this.endpoints,
          overlayHost: this.overlayHost, switchTimeoutMs: this.switchTimeoutMs,
          getRuntime: () => this.activeRuntime,
          setStatus: (status) => this.services.presentation.vaultSwitch.setState(status),
          detachAndDisposeRuntime: () => this.detachAndDisposeRuntime(),
          resetHostForSwitch: () => this.services.resetForVaultSwitch(),
          applyBootState: (boot) => mod.applyBootHostState(boot, this.settings, this.endpoints),
          reloadVaultKeybindings: () => this.keymap.reloadPersistence(),
          activateVault: (boot) => this.activateVaultFromBoot(mod, boot),
          startTreeSeed: (boot) => this.startTreeSeed(mod, boot),
          showSplash: () => this.enterSplash(),
          showActive: async () => { this.stateSignal.set("active"); },
          notifyStatus: (message) => mod.notifyEditorStatus(message, this.activeRuntime),
        },
        targetPath,
        activate ? { activate } : undefined,
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const failure = detail.startsWith("Vault switch failed:") ? detail : `Vault switch failed: ${detail}`;
      console.error("[BasaltHost] Failed to switch vault:", err);
      this.services.presentation.vaultSwitch.setState({ isSwitching: false, targetVaultPath: null, statusMessage: "", errorMessage: failure });
      this.vaultMod?.notifyEditorStatus(failure, this.activeRuntime);
      if (this.activeRuntime || previousState === "splash") this.stateSignal.set(previousState);
      else await this.enterSplash();
      throw new Error(failure, { cause: err });
    } finally {
      this.overlayHost.hideTransition();
    }
  }

  async switchVault(path: string): Promise<AppRuntime> { return this.runGuardedVaultSwitch(path); }
  async trySwitchVault(path: string): Promise<boolean> {
    try { await this.switchVault(path); return true; } catch { return false; }
  }
  async createNewVault(parentPath: string, name: string): Promise<void> {
    if (this.disposed) return;
    await this.runGuardedVaultSwitch(`${parentPath}/${name}`, async () => {
      const raw = (await this.endpoints.queries.create_new_vault({ parent_path: parentPath, name }).then(expectSuccess)) as unknown as BootResult;
      this.createVaultDialog?.close();
      return raw;
    });
  }

  async closeVault(): Promise<void> {
    if (this.disposed) return;
    const currentState = this.stateSignal.get();
    if (currentState === "closing" || currentState === "switching") return;
    if (!this.activeRuntime) {
      await this.enterSplash();
      return;
    }
    this.cancelPendingPhaseB();
    this.stateSignal.set("switching");
    this.overlayHost.showTransition("Saving workspace…");
    try {
      const barrier = await flushVaultWithBarrier(this.activeRuntime, { timeoutMs: this.switchTimeoutMs, action: "close vault" });
      if (!barrier.ok) {
        this.stateSignal.set("active");
        this.vaultMod?.notifyEditorStatus(barrier.message, this.activeRuntime);
        throw new Error(barrier.message);
      }
      // Clear Rust's session/epoch and Main's active-vault mirror before disposing.
      try { expectSuccess(await this.endpoints.queries.clear_vault()); } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        const failure = detail.startsWith("Vault close failed:") ? detail : `Vault close failed: ${detail}`;
        console.error("[BasaltHost] Failed to close vault:", err);
        this.stateSignal.set("active");
        this.vaultMod?.notifyEditorStatus(failure, this.activeRuntime);
        throw new Error(failure, { cause: err });
      }
      this.activeRuntime.app.resetIngressEpoch("vault-close");
      this.detachAndDisposeRuntime();
      this.overlayHost.resetForVaultSwitch();
      this.services.resetForVaultSwitch();
      this.settings.clearVaultOverlay();
      this.setReturningVaultHint(false);
      await this.enterSplash();
    } finally {
      this.overlayHost.hideTransition();
    }
  }

  async flushVault(): Promise<string[]> { return this.activeRuntime ? this.activeRuntime.app.documentAuthority.flushAll() : []; }

  async requestClose(): Promise<boolean> {
    if (this.disposed || this.stateSignal.get() === "closing") return false;
    const previousState = this.stateSignal.get();
    const barrier = await flushVaultWithBarrier(this.activeRuntime, {
      timeoutMs: this.quitTimeoutMs,
      action: "quit",
    });
    if (!barrier.ok) {
      console.error("[quit] keeping window open:", barrier.message);
      this.vaultMod?.notifyEditorStatus(
        `Could not quit: ${barrier.message} The window stays open.`,
        this.activeRuntime,
      );
      return false;
    }
    this.stateSignal.set("closing");
    try {
      expectSuccess(await this.endpoints.hostCommands.flush_and_close());
      return true;
    } catch (error) {
      console.error("[quit] failed to close the window:", error);
      this.vaultMod?.notifyEditorStatus(
        "Could not close the window. Please try again.",
        this.activeRuntime,
      );
      return false;
    } finally {
      // Restore live state when flush_and_close resolves without exiting.
      if (this.stateSignal.get() === "closing") this.stateSignal.set(previousState);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelPendingPhaseB();
    this.ttiCleanup?.();
    this.ttiCleanup = null;
    this.detachAndDisposeRuntime();
    this.createVaultDialog?.close();
    this.chrome?.disposeSplash();
    if (this.splashState) this.splashState.isCreateOpen = false;
    this.disposeVendorRoot();
    this.workspaceFrameEl?.remove();
    this.workspaceFrameEl = null;
    this.workspaceCaptionSlotEl = null;
    this.workspaceHostEl = null;
    this.overlayHost.dispose();
    this.services.dispose();
    this.settings.dispose();
    this.store.dispose();
    this.events.clear();
  }

  private async ensureVendorEscapeRoot(): Promise<VendorEscapeRoot> {
    if (this.vendorEscapeRoot) return this.vendorEscapeRoot;
    if (!this.vendorEscapePromise) {
      if (!this.vendorRootEl) {
        const el = document.createElement("div");
        el.setAttribute("data-basalt-vendor-escape-root", "");
        el.style.display = "contents";
        this.vendorRootEl = el;
        (this.rootEl ?? document.body).appendChild(el);
      }
      const container = this.vendorRootEl;
      this.vendorEscapePromise = this.loadVendorEscapeRoot(container).then(
        (root) => {
          if (this.disposed) {
            root.dispose();
            return root;
          }
          this.vendorEscapeRoot = root;
          return root;
        },
      );
    }
    return this.vendorEscapePromise;
  }

  private disposeVendorRoot(): void {
    this.vendorEscapeRoot?.dispose();
    this.vendorEscapeRoot = null;
    this.vendorEscapePromise = null;
    this.vendorRootEl?.remove();
    this.vendorRootEl = null;
  }

  private cancelPendingPhaseB(): void {
    this.phaseBGeneration++; this.pendingPhaseB = null;
    if (this.phaseBRafId !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.phaseBRafId);
    if (this.phaseBTimerId !== null) clearTimeout(this.phaseBTimerId);
    this.phaseBRafId = null; this.phaseBTimerId = null;
  }
  /** Synchronously flush deferred Phase-B hydration before an interaction or teardown. */
  flushPendingPhaseB(): void {
    const run = this.pendingPhaseB;
    if (!run) return;
    if (this.phaseBRafId !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.phaseBRafId);
    if (this.phaseBTimerId !== null) clearTimeout(this.phaseBTimerId);
    this.phaseBRafId = null; this.phaseBTimerId = null; this.pendingPhaseB = null;
    run();
  }
  private schedulePhaseB(gen: number): void {
    const trigger = () => { this.phaseBTimerId = null; if (!this.disposed && this.phaseBGeneration === gen) this.flushPendingPhaseB(); };
    const queueTask = () => { this.phaseBRafId = null; if (!this.disposed && this.phaseBGeneration === gen) this.phaseBTimerId = setTimeout(trigger, 0); };
    if (typeof requestAnimationFrame === "function") this.phaseBRafId = requestAnimationFrame(queueTask);
    else this.phaseBTimerId = setTimeout(trigger, 0);
  }
  private activateVaultFromBoot(mod: HostVaultModule, boot: BootResult): AppRuntime {
    this.cancelPendingPhaseB();
    this.chrome?.disposeSplash();
    if (this.splashState) this.splashState.isCreateOpen = false;
    const vaultPath = boot.vault_path;
    this.setReturningVaultHint(Boolean(vaultPath));
    const { frameEl, captionSlot, workspaceHostEl } = this.ensureWorkspaceFrame();
    const runtime = mod.createAppRuntime({
      directTransport: this.directTransport, hostEndpoints: this.endpoints,
      hostEvents: this.events, hostSettings: this.settings, hostServices: this.services,
      updates: this.updates, overlayHost: this.overlayHost,
      getEscapeRoot: () => this.ensureVendorEscapeRoot(),
      listen: this.listen, vaultPath, initialSettings: this.settings.getAll(),
      boot, manageQuitListener: false, deferPhaseB: true,
    });
    runtime.hydrate(boot.workspace ?? null);
    runtime.app.vault.setSessionInfo({ vaultPath, bootReady: true });
    runtime.workspace.attachTo(workspaceHostEl);
    this.activeRuntime = runtime;
    const gen = this.phaseBGeneration;
    this.pendingPhaseB = () => {
      if (this.disposed || this.phaseBGeneration !== gen || this.activeRuntime !== runtime) return;
      this.runContributionsOnce(mod);
      runtime.runPhaseB();
      const mountChrome = (chrome: HostChromeController) => {
        if (this.disposed || this.phaseBGeneration !== gen || this.activeRuntime !== runtime) return;
        chrome.mountActive({
          runtime, frameEl, captionSlot, commands: this.commands, endpoints: this.endpoints, overlayHost: this.overlayHost, updates: this.updates,
          onSwitchVault: (path) => this.trySwitchVault(path), onOpenRecovered: (path) => { void mod.openNote(path); },
          statusBarSources: mod.createNativeStatusBarSources(this.services.presentation, () => this.activeRuntime?.app.presentation ?? null),
          zoomSource: mod.createNativeZoomIndicatorSource(this.services.presentation),
        });
      };
      if (this.chrome) mountChrome(this.chrome);
      else void mod.loadHostChromeModule().then((m) => { if (!this.disposed) { this.chrome ??= m.createHostChromeController(); mountChrome(this.chrome); } });
      this.schedulePreloads();
    };
    this.schedulePhaseB(gen);
    return runtime;
  }
  private detachAndDisposeRuntime(): void {
    this.cancelPendingPhaseB();
    this.chrome?.disposeActive(this.overlayHost);
    const runtime = this.activeRuntime;
    this.activeRuntime = null;
    if (!runtime) return;
    runtime.workspace.containerEl.remove();
    runtime.dispose();
  }
  private async enterSplash(): Promise<void> {
    this.stateSignal.set("splash");
    if (!this.rootEl || this.disposed) return;
    const splashMod = await import("./hostSplash");
    if (this.disposed || this.stateSignal.get() !== "splash" || !this.rootEl) return;
    this.splashState ??= splashMod.createSplashMutableState();
    this.createVaultDialog ??= splashMod.createVaultDialogController({
      state: this.splashState, getRootEl: () => this.rootEl, isDisposed: () => this.disposed,
    });
    this.chrome ??= splashMod.createHostChromeController();
    const { resolveThemeId, previewTheme } = splashMod.createSplashThemeHelpers(() => this.settings.getAll());
    splashMod.mountHostSplash({
      rootEl: this.rootEl, state: this.splashState, endpoints: this.endpoints, chrome: this.chrome, resolveThemeId, previewTheme,
      commitTheme: (id) => void this.settings.set("theme", id).catch((err) => { console.warn("[BasaltHost] Failed to save theme:", err); const reverted = resolveThemeId(); previewTheme(reverted); this.chrome?.updateSplash({ committedThemeId: reverted }); }),
      isSplashActive: () => this.stateSignal.get() === "splash",
      switchVault: (path) => this.switchVault(path),
      createNewVault: (parentPath, name) => this.createNewVault(parentPath, name),
      openCreateDialog: (controller) => void this.createVaultDialog?.open(controller),
      onAppliedSettings: (applied) => this.settings.applyAll(applied),
      onClearOnboardingPrompt: () => this.activeRuntime?.app.presentation.onboarding.store.getState().setStatus(null),
      onImportWarning: (message) => this.overlayHost.notices.show({ message, scope: "host" }),
    });
  }

  private startTreeSeed(mod: HostVaultModule, boot: BootResult, earlyRawPromise?: Promise<ArrayBuffer | ArrayBufferView | null>): void {
    const targetRuntime = this.activeRuntime;
    mod.startHostTreeSeed({ boot, endpoints: this.endpoints, earlyRawPromise, isStale: () => this.disposed || this.activeRuntime !== targetRuntime, runtime: targetRuntime });
  }

  private ensureWorkspaceFrame() {
    if (this.workspaceFrameEl && this.workspaceCaptionSlotEl && this.workspaceHostEl) {
      if (this.rootEl && !this.workspaceFrameEl.parentElement) this.rootEl.appendChild(this.workspaceFrameEl);
      return { frameEl: this.workspaceFrameEl, captionSlot: this.workspaceCaptionSlotEl, workspaceHostEl: this.workspaceHostEl };
    }
    const { frameEl, captionSlot, workspaceHostEl } = createWorkspaceFrameElements();
    this.workspaceFrameEl = frameEl;
    this.workspaceCaptionSlotEl = captionSlot;
    this.workspaceHostEl = workspaceHostEl;
    this.rootEl?.appendChild(frameEl);
    return { frameEl, captionSlot, workspaceHostEl };
  }

  private enterBootError(error: unknown): void {
    if (typeof document !== "undefined") document.getElementById("startup-splash")?.remove();
    this.stateSignal.set("boot-error");
    this.overlayHost.showBootError(error, { onReload: () => this.reloadWindow(), onResetLayout: () => this.resetLayout() });
  }

  private recordTtiPaint(boot: BootResult): void {
    this.ttiCleanup?.();
    this.ttiCleanup = recordBootTtiPaint(boot, this.schedulePreloads, this.writeReport, () => this.flushPendingPhaseB());
  }
}

export function createBasaltHost(options?: BasaltHostOptions): BasaltHost { return new BasaltHost(options); }
