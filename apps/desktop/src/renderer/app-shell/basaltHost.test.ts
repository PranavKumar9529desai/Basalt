// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EventBus,
  ViewStateRegistry,
  type AppHub,
  type BasaltViewDescriptor,
} from "@workspace/app-api";
import { createCommandService } from "@workspace/commands/pure";
import {
  createKeybindingService,
  type KeybindingService,
} from "@workspace/keybindings/pure";
import type { EndpointTables } from "@workspace/platform";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { clearAppRuntime, getAppRuntime, setAppRuntime } from "../shared/actions/appRuntimeRef";
import { openSettings } from "../shared/actions/openSettings";
import { createWorkspaceEventSink, ViewRegistry } from "../shared/app";
import type { App } from "../shared/app/App";
import { createHostPresentation } from "../shared/app/hostPresentation";
import { createVaultPresentation } from "../shared/app/vaultPresentation";
import {
  registerSettingsSections,
  settingsCommandDeclarations,
} from "../features/settings";
import type { SettingsClientLike } from "../features/settings/runtime";
import { Workspace } from "../features/workspace";
import { createFakeTransport, type FakeTransport } from "../shared/app/testing";
import { EARLY_IPC_HANDOFF_KEY } from "../shared/session/bootTransport";
import { getActiveBasaltHost } from "../shared/session/hostRef";
import { useVaultSwitchStore } from "../shared/session/vaultSwitch";
import type { BootResult } from "../features/vault";
import { BasaltHost, type BasaltHostState } from "./basaltHost";
import type { VendorEscapeRoot } from "./vendorEscapeRoot";
import { createBuiltinViewDescriptors } from "./registrations";
import { ViewHost } from "./viewHost";

function makeBoot(overrides: Partial<BootResult> = {}): BootResult {
  return {
    vault_path: "/vaults/alpha",
    note_count: 1,
    status: "loaded_cache",
    tree: [],
    settings: { theme: "dark", fontSize: 14 },
    vault_settings: { fileSortOrder: "name-asc" },
    workspace: {
      version: 5,
      main: {
        id: "pane-main",
        type: "tabs",
        currentTab: 0,
        children: [
          { id: "empty-1", type: "leaf", state: { type: "empty", state: {} } },
        ],
      },
      left: {
        id: "sidedock-left",
        type: "split",
        direction: "vertical",
        collapsed: false,
        width: 280,
        children: [],
      },
      right: {
        id: "sidedock-right",
        type: "split",
        direction: "vertical",
        collapsed: true,
        width: 300,
        children: [],
      },
      active: "empty-1",
    } as unknown as BootResult["workspace"],
    timings: {},
    indexing: false,
    theme_bundle: null,
    ...overrides,
  };
}

function createMockEscapeRoot() {
  let disposed = false;
  const root: VendorEscapeRoot = {
    rootEl: document.createElement("div"),
    overlayEl: document.createElement("div"),
    mountLeaf: vi.fn(() => document.createElement("div")),
    updateLeaf: vi.fn(),
    setLeafVisible: vi.fn(),
    unmountLeaf: vi.fn(),
    getLeafHostEl: vi.fn(() => null),
    getMountedLeafIds: vi.fn(() => []),
    dispose() {
      disposed = true;
    },
  };
  return {
    isDisposed: () => disposed,
    load: vi.fn(async (_containerEl: HTMLElement) => root),
  };
}

function createRootEl(): HTMLDivElement {
  const el = document.createElement("div");
  el.id = "root";
  const splash = document.createElement("div");
  splash.id = "startup-splash";
  el.appendChild(splash);
  document.body.appendChild(el);
  return el;
}

describe("BasaltHost", () => {
  let rootEl: HTMLDivElement;
  let transport: FakeTransport;
  let host: BasaltHost | null = null;

  beforeEach(() => {
    document.body.innerHTML = "";
    delete (window as unknown as Record<string, unknown>)[EARLY_IPC_HANDOFF_KEY];
    rootEl = createRootEl();
    transport = createFakeTransport();
    useVaultSwitchStore.setState({
      isSwitching: false,
      targetVaultPath: null,
      statusMessage: "",
      errorMessage: null,
    });
  });

  afterEach(() => {
    host?.dispose();
    host = null;
    delete (window as unknown as Record<string, unknown>)[EARLY_IPC_HANDOFF_KEY];
    document.body.innerHTML = "";
  });

  it("boots into Splash with no VaultRuntime when vault_path is null", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: null, status: "no_vault" }));
    const states: BasaltHostState[] = [];
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
    });
    host.state.subscribe(() => states.push(host!.state.get()));

    await host.boot();

    expect(host.state.get()).toBe("splash");
    expect(states).toContain("splash");
    expect(host.runtime).toBeNull();
    expect(getAppRuntime()).toBeNull();
    expect(escape.load).not.toHaveBeenCalled();
    expect(rootEl.querySelector("[data-basalt-vault-splash]")).not.toBeNull();
    expect(document.getElementById("startup-splash")).toBeNull();
  });

  it("consumes and deletes the one-shot earlyIpc handoff and boots Active", async () => {
    const escape = createMockEscapeRoot();
    const bootPayload = makeBoot({ vault_path: "/vaults/early" });
    const treeBytes = [
      {
        name: "note.md",
        path: "note.md",
        kind: "file" as const,
        depth: 0,
        childCount: 0,
        mtime: 1,
        ctime: 1,
      },
    ];
    (window as unknown as Record<string, unknown>)[EARLY_IPC_HANDOFF_KEY] = {
      bootPromise: Promise.resolve(bootPayload),
      treePromise: Promise.resolve(treeBytes),
      transport,
    };

    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
    });

    await host.boot();

    expect(EARLY_IPC_HANDOFF_KEY in window).toBe(false);
    expect(transport.callsTo("boot")).toHaveLength(0);
    expect(host.state.get()).toBe("active");
    expect(host.runtime?.vaultPath).toBe("/vaults/early");
    expect(getAppRuntime()).toBe(host.runtime);
    expect(host.directTransport).toBe(transport);
        expect(rootEl.querySelector("[data-basalt-workspace-frame]")).not.toBeNull();
  });

  it("enters BootError and renders imperative recovery actions when boot throws", async () => {
    const escape = createMockEscapeRoot();
    const reloadWindow = vi.fn();
    const resetLayout = vi.fn(async () => {});
    transport.setResult("boot", () => {
      throw new Error("corrupt workspace snapshot");
    });

    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      reloadWindow,
      resetLayout,
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
    });

    await expect(host.boot()).rejects.toThrow("corrupt workspace snapshot");
    expect(host.state.get()).toBe("boot-error");
    expect(host.overlayHost.isBootErrorVisible).toBe(true);
    expect(escape.load).not.toHaveBeenCalled();

    const resetBtn = rootEl.querySelector<HTMLButtonElement>(
      'button[aria-label="Reset workspace layout"]',
    );
    expect(resetBtn).not.toBeNull();
    resetBtn!.click();
    await vi.waitFor(() => {
      expect(resetLayout).toHaveBeenCalledTimes(1);
      expect(reloadWindow).toHaveBeenCalledTimes(1);
    });
  });

  it("switches vaults in order, replaces vault settings overlay, and keeps host services alive", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult(
      "boot",
      makeBoot({
        vault_path: "/vaults/a",
        settings: { theme: "dark", fontSize: 15 },
        vault_settings: { fileSortOrder: "name-desc", tabSize: "4" },
      }),
    );
    transport.setResult(
      "set_vault",
      makeBoot({
        vault_path: "/vaults/b",
        settings: { theme: "dark", fontSize: 15 },
        vault_settings: { fileSortOrder: "mtime-desc" },
      }),
    );
    transport.setResult("get_vault_tree", new Uint8Array());

    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
    });
    await host.boot();

    const oldRuntime = host.runtime!;
    const hostEvents = host.events;
    const hostSettings = host.settings;
    const hostEndpoints = host.endpoints;
    const hostTransport = host.directTransport;
    expect(host.settings.get("tabSize")).toBe("4");
    expect(host.settings.get("fileSortOrder")).toBe("name-desc");

    const presentation = host.services.presentation;
    presentation.commandPalette.getState().openPalette("editor:save");
    presentation.showZoomIndicator("125%");
    presentation.themePreview.setState({
      isOpen: true,
      initialThemeId: null,
      candidateThemeId: null,
    });
    expect(presentation.settingsData.getRaw("fileSortOrder")).toBe("name-desc");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const order: string[] = [];
    const origFlushAll = oldRuntime.app.documentAuthority.flushAll.bind(
      oldRuntime.app.documentAuthority,
    );
    vi.spyOn(oldRuntime.app.documentAuthority, "flushAll").mockImplementation(
      async () => {
        order.push("flushAll");
        return origFlushAll();
      },
    );
    const origFlush = oldRuntime.flush.bind(oldRuntime);
    vi.spyOn(oldRuntime, "flush").mockImplementation(async (opts) => {
      order.push("flushWorkspace");
      return origFlush(opts);
    });
    const origDispose = oldRuntime.dispose.bind(oldRuntime);
    vi.spyOn(oldRuntime, "dispose").mockImplementation(() => {
      order.push("disposeOld");
      origDispose();
    });
    const origSetVault = transport.callsTo.bind(transport);

    const nextRuntime = await host.switchVault("/vaults/b");

    expect(order).toEqual(["flushAll", "flushWorkspace", "disposeOld"]);
    expect(origSetVault("set_vault")).toHaveLength(1);
    expect(origSetVault("boot")).toHaveLength(1);
    expect(nextRuntime).not.toBe(oldRuntime);
    expect(nextRuntime.vaultPath).toBe("/vaults/b");
    expect(host.state.get()).toBe("active");
    expect(host.events).toBe(hostEvents);
    expect(host.settings).toBe(hostSettings);
    expect(host.endpoints).toBe(hostEndpoints);
    expect(host.directTransport).toBe(hostTransport);
    // Stale vault key `tabSize` from vault A is cleared; app tier stays intact.
    expect(host.settings.get("fontSize")).toBe(15);
    expect(host.settings.get("fileSortOrder")).toBe("mtime-desc");
    expect(host.settings.get("tabSize")).not.toBe("4");
    expect(host.overlayHost.isTransitionVisible).toBe(false);
    expect(host.getSwitchSnapshot().errorMessage).toBeNull();
    expect(presentation.commandPalette.getState().open).toBe(false);
    expect(presentation.zoomIndicator.getState().visible).toBe(false);
    expect(presentation.themePreview.getState().isOpen).toBe(false);
    expect(presentation.settingsData.getRaw("fileSortOrder")).toBe(
      "mtime-desc",
    );
    expect(
      warnSpy.mock.calls.some((call) =>
        String(call[0]).includes("already registered"),
      ),
    ).toBe(false);
    warnSpy.mockRestore();
  });

  it("aborts switch with actionable error when documents stay dirty after retry", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
    });
    await host.boot();
    const runtime = host.runtime!;
    vi.spyOn(runtime.app.documentAuthority, "flushAll").mockResolvedValue([
      "notes/unsaved.md",
    ]);

    await expect(host.switchVault("/vaults/b")).rejects.toThrow(
      /notes\/unsaved\.md/,
    );
    expect(host.runtime).toBe(runtime);
    expect(host.state.get()).toBe("active");
    expect(transport.callsTo("set_vault")).toHaveLength(0);
    expect(host.overlayHost.isTransitionVisible).toBe(false);
    expect(host.getSwitchSnapshot().errorMessage).toContain("notes/unsaved.md");
    expect(useVaultSwitchStore.getState().errorMessage).toContain(
      "notes/unsaved.md",
    );
  });

  it("aborts switch on flush timeout while keeping the active runtime intact", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
      switchTimeoutMs: 20,
    });
    await host.boot();
    const runtime = host.runtime!;
    vi.spyOn(runtime.app.documentAuthority, "flushAll").mockImplementation(
      () => new Promise(() => {}),
    );

    await expect(host.switchVault("/vaults/b")).rejects.toThrow(/timed out/i);
    expect(host.runtime).toBe(runtime);
    expect(host.state.get()).toBe("active");
    expect(transport.callsTo("set_vault")).toHaveLength(0);
    expect(host.overlayHost.isTransitionVisible).toBe(false);
  });

  it("blocks requestClose when flush fails and closes cleanly when flush succeeds", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    transport.setResult("flush_and_close", undefined);
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
    });
    await host.boot();
    const runtime = host.runtime!;
    const flushSpy = vi
      .spyOn(runtime.app.documentAuthority, "flushAll")
      .mockResolvedValue(["dirty.md"]);

    await expect(host.requestClose()).resolves.toBe(false);
    expect(host.state.get()).toBe("active");
    expect(transport.callsTo("flush_and_close")).toHaveLength(0);

    flushSpy.mockResolvedValue([]);
    await expect(host.requestClose()).resolves.toBe(true);
    expect(host.state.get()).toBe("closing");
    expect(transport.callsTo("flush_and_close")).toHaveLength(1);
  });

  it("disposes cleanly and clears the active host reference", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
    });
    await host.boot();
    expect(getActiveBasaltHost()).toBe(host);
    await (
      host as unknown as { ensureVendorEscapeRoot(): Promise<VendorEscapeRoot> }
    ).ensureVendorEscapeRoot();

    host.dispose();
    expect(getActiveBasaltHost()).toBeNull();
    expect(getAppRuntime()).toBeNull();
    expect(escape.isDisposed()).toBe(true);
    host = null;
  });

  it("owns isolated per-host services, resets drag/context/scopes on switch, and gates dev globals", async () => {
    const escapeA = createMockEscapeRoot();
    const escapeB = createMockEscapeRoot();
    const transportA = createFakeTransport();
    const transportB = createFakeTransport();
    transportA.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    transportA.setResult("set_vault", makeBoot({ vault_path: "/vaults/b" }));
    transportA.setResult("get_vault_tree", new Uint8Array());
    transportB.setResult("boot", makeBoot({ vault_path: "/vaults/c" }));

    const hostA = new BasaltHost({
      rootEl,
      transport: transportA,
      listen: transportA.listen,
      loadVendorEscapeRoot: escapeA.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
      devBridgeEnabled: false,
    });
    const hostB = new BasaltHost({
      rootEl: document.createElement("div"),
      transport: transportB,
      listen: transportB.listen,
      loadVendorEscapeRoot: escapeB.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
      devBridgeEnabled: false,
    });

    try {
      expect(hostA.commands).not.toBe(hostB.commands);
      expect(hostA.keymap).not.toBe(hostB.keymap);
      expect(hostA.scopeManager).not.toBe(hostB.scopeManager);
      expect(hostA.coreContributions).not.toBe(hostB.coreContributions);
      expect(hostA.wasm).not.toBe(hostB.wasm);
      expect(hostA.devBridge).not.toBe(hostB.devBridge);
      expect(hostA.clipboard).not.toBe(hostB.clipboard);
      expect(hostA.fileDrag).not.toBe(hostB.fileDrag);
      expect(hostA.settings).not.toBe(hostB.settings);
      expect(hostA.wasm.status).toBe("idle");

      await hostA.boot();
      expect(
        "__basaltAppRuntime" in (window as unknown as Record<string, unknown>),
      ).toBe(false);

      hostA.keymap.setContext("editorFocused", true);
      hostA.keymap.pushScope(undefined, "modal-open", true);
      const cancelDragSpy = vi.spyOn(hostA.fileDrag, "reset");
      const oldRuntime = hostA.runtime!;
      oldRuntime.contributions.apply(
        { id: "vault-a", kind: "plugin" },
        {
          commands: [
            {
              id: "app:open-settings",
              name: "Vault A Action",
              icon: "settings",
              available: () => true,
              action: () => {},
            },
          ],
        },
      );
      expect(hostA.commands.hasCommand("app:open-settings")).toBe(true);

      await hostA.switchVault("/vaults/b");
      expect(cancelDragSpy).toHaveBeenCalledTimes(1);
      expect(hostA.keymap.getContext()).toEqual({});
      expect(hostA.scopeManager.currentScope().name).toBe("root");
      expect(hostA.commands.hasCommand("app:open-settings")).toBe(false);
    } finally {
      hostB.dispose();
      hostA.dispose();
    }
  });

  it("keeps the active runtime, transport generation, and events usable when set_vault fails", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    transport.setResult("set_vault", () => {
      throw new Error("vault database busy");
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      host = new BasaltHost({
        rootEl,
        transport,
        listen: transport.listen,
        loadVendorEscapeRoot: escape.load,
        runContributions: vi.fn(),
        schedulePreloads: vi.fn(),
        writeReport: vi.fn(),
      });
      await host.boot();
      const oldRuntime = host.runtime!;
      const genBefore = transport.snapshotGeneration();

      const seen: unknown[] = [];
      host.events.on("vault:indexing-complete", (p) => seen.push(p));

      await expect(host.switchVault("/vaults/busy")).rejects.toThrow(
        /vault database busy/,
      );

      expect(host.state.get()).toBe("active");
      expect(host.runtime).toBe(oldRuntime);
      expect(transport.snapshotGeneration()).toBe(genBefore);
      expect(host.overlayHost.isTransitionVisible).toBe(false);
      expect(host.getSwitchSnapshot().errorMessage).toContain("vault database busy");

      // Subsequent RPC and event delivery continue working on the old vault.
      transport.setResult("get_vault_revision", { generation: 1, revision: 5 });
      const rev = await host.endpoints.queries.get_vault_revision();
      expect(rev.ok).toBe(true);
      transport.emit("vault://indexing-complete", { total: 1, duration_ms: 1 });
      expect(seen).toEqual([{ total: 1, duration_ms: 1 }]);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("mounts Splash instead of leaving a blank screen when switchVault fails without an active runtime", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: null, status: "no_vault" }));
    transport.setResult("set_vault", () => {
      throw new Error("missing vault");
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      host = new BasaltHost({
        rootEl,
        transport,
        listen: transport.listen,
        loadVendorEscapeRoot: escape.load,
        runContributions: vi.fn(),
        schedulePreloads: vi.fn(),
        writeReport: vi.fn(),
      });
      await host.boot();
      expect(host.state.get()).toBe("splash");

      await expect(host.switchVault("/vaults/missing")).rejects.toThrow(/missing vault/);
      expect(host.state.get()).toBe("splash");
      expect(host.runtime).toBeNull();
      expect(rootEl.querySelector("[data-basalt-vault-splash]")).not.toBeNull();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("closes the active vault through clear_vault after a clean flush and returns to Splash", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
    });
    await host.boot();
    const runtime = host.runtime!;
    const order: string[] = [];
    const origFlushAll = runtime.app.documentAuthority.flushAll.bind(
      runtime.app.documentAuthority,
    );
    vi.spyOn(runtime.app.documentAuthority, "flushAll").mockImplementation(
      async () => {
        order.push("flushAll");
        return origFlushAll();
      },
    );
    transport.setResult("clear_vault", () => {
      order.push("clear_vault");
      return { success: true };
    });

    host.services.presentation.commandPalette.getState().openPalette("editor:save");
    host.services.presentation.showZoomIndicator("125%");
    host.services.presentation.settingsData.replaceValues({
      theme: "dark",
      fileSortOrder: "mtime-desc",
    });
    await host.closeVault();

    expect(order).toEqual(["flushAll", "clear_vault"]);
    expect(host.services.presentation.commandPalette.getState().open).toBe(false);
    expect(host.services.presentation.zoomIndicator.getState().visible).toBe(false);
    const splashValues = host.services.presentation.settingsData.getSnapshot();
    expect(splashValues.theme).toBe("dark");
    expect(splashValues.fileSortOrder).not.toBe("mtime-desc");
    expect(transport.callsTo("clear_vault")).toHaveLength(1);
    expect(host.runtime).toBeNull();
    expect(host.state.get()).toBe("splash");
    expect(host.overlayHost.isTransitionVisible).toBe(false);
    expect(rootEl.querySelector("[data-basalt-vault-splash]")).not.toBeNull();
  });

  it("keeps the active vault clean and usable when clear_vault fails", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
    });
    await host.boot();
    const runtime = host.runtime!;
    transport.setError("clear_vault", "internal", "backend close failed");
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(host.closeVault()).rejects.toThrow(/backend close failed/);
      expect(host.runtime).toBe(runtime);
      expect(host.state.get()).toBe("active");
      expect(host.overlayHost.isTransitionVisible).toBe(false);
      expect(host.settings.get("fileSortOrder")).toBe("name-asc");
      expect(transport.callsTo("clear_vault")).toHaveLength(1);

      transport.setResult("get_vault_revision", { generation: 1, revision: 5 });
      const rev = await host.endpoints.queries.get_vault_revision();
      expect(rev.ok).toBe(true);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("does not call clear_vault when the close flush barrier fails", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: vi.fn(),
      schedulePreloads: vi.fn(),
      writeReport: vi.fn(),
    });
    await host.boot();
    const runtime = host.runtime!;
    vi.spyOn(runtime.app.documentAuthority, "flushAll").mockResolvedValue([
      "notes/unsaved.md",
    ]);

    await expect(host.closeVault()).rejects.toThrow(/notes\/unsaved\.md/);
    expect(transport.callsTo("clear_vault")).toHaveLength(0);
    expect(host.runtime).toBe(runtime);
    expect(host.state.get()).toBe("active");
    expect(host.overlayHost.isTransitionVisible).toBe(false);
  });

  it("routes createNewVault through the guarded switch barrier and overlay/scope reset", async () => {
    const escape = createMockEscapeRoot();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    transport.setResult(
      "create_new_vault",
      makeBoot({ vault_path: "/vaults/new" }),
    );
    transport.setResult("get_vault_tree", new Uint8Array());
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      host = new BasaltHost({
        rootEl,
        transport,
        listen: transport.listen,
        loadVendorEscapeRoot: escape.load,
        runContributions: vi.fn(),
        schedulePreloads: vi.fn(),
        writeReport: vi.fn(),
      });
      await host.boot();
      const oldRuntime = host.runtime!;
      const flushSpy = vi
        .spyOn(oldRuntime.app.documentAuthority, "flushAll")
        .mockResolvedValue(["unsaved.md"]);

      await expect(host.createNewVault("/vaults", "new")).rejects.toThrow(
        /unsaved\.md/,
      );
      expect(transport.callsTo("create_new_vault")).toHaveLength(0);
      expect(host.runtime).toBe(oldRuntime);
      expect(host.state.get()).toBe("active");

      flushSpy.mockResolvedValue([]);
      const resetOverlaySpy = vi.spyOn(host.overlayHost, "resetForVaultSwitch");
      const resetServicesSpy = vi.spyOn(host.services, "resetForVaultSwitch");
      const resetEpochSpy = vi.spyOn(oldRuntime.app, "resetIngressEpoch");
      const reloadKeymapSpy = vi.spyOn(host.keymap, "reloadPersistence");
      const genBefore = transport.snapshotGeneration();

      await host.createNewVault("/vaults", "new");
      expect(transport.callsTo("create_new_vault")).toHaveLength(1);
      expect(resetEpochSpy).toHaveBeenCalledWith("vault-switch");
      expect(resetOverlaySpy).toHaveBeenCalledTimes(1);
      expect(resetServicesSpy).toHaveBeenCalledTimes(1);
      expect(reloadKeymapSpy).toHaveBeenCalledTimes(1);
      expect(transport.snapshotGeneration()).toBe(genBefore);
      expect(host.runtime).not.toBe(oldRuntime);
      expect(host.runtime?.vaultPath).toBe("/vaults/new");
      expect(host.state.get()).toBe("active");
    } finally {
      errorSpy.mockRestore();
    }
  });
});

interface FakeSettingsHarness {
  readonly client: SettingsClientLike;
  readonly values: Record<string, unknown>;
  readonly writes: Array<[string, unknown]>;
}

function createFakeSettingsClient(): FakeSettingsHarness {
  const values: Record<string, unknown> = {};
  const writes: Array<[string, unknown]> = [];
  const listeners = new Set<
    (payload: { key: string; value: unknown }) => void
  >();
  const notify = (key: string, value: unknown) => {
    for (const listener of listeners) listener({ key, value });
  };
  const client: SettingsClientLike = {
    getAll: () => ({ ...values }),
    applyAll(incoming) {
      for (const [key, value] of Object.entries(incoming)) {
        values[key] = value;
        notify(key, value);
      }
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async set(key, value) {
      writes.push([key, value]);
      values[key] = value;
      notify(key, value);
    },
  };
  return { client, values, writes };
}

function makeEndpoints(): EndpointTables {
  const ok = async (value: unknown) => ({ ok: true as const, value });
  return {
    queries: {
      list_snippets: async () => ok([]),
      set_snippet_enabled: async () =>
        ok({ compiledCss: "", enabledSnippets: [] }),
      get_system_fonts: async () => ok(["Inter"]),
    },
  } as unknown as EndpointTables;
}

function makeHarness(snapshot?: unknown) {
  const events = new EventBus();
  const views = new ViewRegistry();
  const viewStates = new ViewStateRegistry();
  const workspace = new Workspace({
    views,
    events: createWorkspaceEventSink(events),
  });
  const hostPresentation = createHostPresentation();
  const settings = createFakeSettingsClient();
  hostPresentation.bindSettingsClient(settings.client);
  registerSettingsSections(hostPresentation);
  registerSettingsSections(hostPresentation);
  const vaultPresentation = createVaultPresentation();
  const endpoints = makeEndpoints();
  const commands = createCommandService();
  commands.register({
    id: "test.command",
    name: "Test command",
    category: "Test",
    available: () => true,
    action: () => {},
  });
  const keymap: KeybindingService = createKeybindingService({ commands });
  const app = {
    events,
    views,
    viewStates,
    workspace,
    endpoints,
    presentation: vaultPresentation,
    hostPresentation,
    keymap,
    commands,
    vault: {
      vaultPath: "/vault",
      vaultName: "vault",
      getTreeBytes: async () => new Uint8Array(),
    },
    settings: {
      get: (key: string) => hostPresentation.settingsData.getRaw(key),
      set: async (key: string, value: unknown) =>
        hostPresentation.settingsData.write(key, value),
      has: (key: string) => key in hostPresentation.settingsData.getSnapshot(),
      getAll: () => hostPresentation.settingsData.getSnapshot(),
      onChanged: () => () => {},
      applyAll: () => {},
    },
  } as unknown as App & AppHub;

  const descriptor = createBuiltinViewDescriptors({
    services: {} as never,
    getEscapeRoot: async () => {
      throw new Error("unused");
    },
    presentation: vaultPresentation,
    hostPresentation,
  }).find((candidate) => candidate.type === "settings");
  if (!descriptor) throw new Error("settings descriptor missing");
  views.register({
    ...(descriptor as BasaltViewDescriptor),
    title: descriptor.name,
  });

  if (snapshot !== undefined) {
    workspace.hydrate(snapshot as never);
  }
  const host = new ViewHost({
    app,
    workspace,
    shouldManage: (type) => views.isNative(type),
  });
  setAppRuntime({
    app,
    workspace,
    vaultPath: "/vault",
    hostPresentation,
    flush: async () => "clean",
    dispose: () => {},
  } as never);

  return {
    events,
    views,
    viewStates,
    workspace,
    hostPresentation,
    settings,
    descriptor,
    host,
    cleanup: () => {
      clearAppRuntime();
      host.dispose();
      vaultPresentation.dispose();
      workspace.dispose();
      views.dispose();
      viewStates.clear();
      events.clear();
      hostPresentation.dispose();
      commands.dispose();
      keymap.dispose();
    },
  };
}

async function mountSettingsLeaf(
  h: ReturnType<typeof makeHarness>,
  initialState: Record<string, unknown> = {},
) {
  const leaf = h.workspace.getLeaf({
    viewType: "settings",
    state: initialState,
    newTab: true,
  });
  document.body.appendChild(leaf.contentEl);
  await vi.waitFor(() => {
    expect(
      leaf.contentEl.querySelector("[data-basalt-settings]"),
    ).not.toBeNull();
  });
  return leaf;
}

function sectionButton(container: HTMLElement, id: string) {
  return container.querySelector<HTMLButtonElement>(
    `button[data-section-id="${id}"]`,
  );
}

function searchInput(container: HTMLElement) {
  return container.querySelector<HTMLInputElement>(
    'input[aria-label="Search settings"]',
  )!;
}

function typeSearch(input: HTMLInputElement, value: string): void {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function heading(container: HTMLElement): string {
  return container.querySelector("h2")?.textContent ?? "";
}

function findPluginRow(container: HTMLElement, pluginName: string) {
  return Array.from(container.querySelectorAll<HTMLElement>("div")).find(
    (candidate) =>
      candidate.querySelector('span[class*="sat-type-body"]')?.textContent ===
      pluginName,
  );
}

let harness: ReturnType<typeof makeHarness> | null = null;

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
  if (typeof Element.prototype.scrollIntoView !== "function") {
    Element.prototype.scrollIntoView = () => {};
  }
});

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  harness?.cleanup();
  harness = null;
  document.body.innerHTML = "";
});


describe("settings BasaltView integration", () => {
  it("opens one singleton settings tab from the command and deep-links sections", async () => {
    harness = makeHarness();
    const declarations = settingsCommandDeclarations(() => harness!.hostPresentation);
    const open = declarations.find((d) => d.id === "app:open-settings")!;
    open.action();
    const leaves = harness.workspace
      .getAllLeaves()
      .filter((leaf) => leaf.viewType === "settings");
    expect(leaves).toHaveLength(1);
    const leaf = leaves[0]!;
    document.body.appendChild(leaf.contentEl);
    await vi.waitFor(() => {
      expect(heading(leaf.contentEl)).toBe("General");
    });
    expect(leaf.getTitle()).toBe("Settings");

    open.action();
    expect(
      harness.workspace
        .getAllLeaves()
        .filter((candidate) => candidate.viewType === "settings"),
    ).toHaveLength(1);

    harness.hostPresentation.openSettings("editor");
    await vi.waitFor(() => expect(heading(leaf.contentEl)).toBe("Editor"));
    expect(openSettings("files-links")).toBe(leaf);
    await vi.waitFor(() =>
      expect(heading(leaf.contentEl)).toBe("Files and links"),
    );
    expect(leaf.state.viewState).toMatchObject({
      activeSection: "files-links",
    });
    expect(
      harness.workspace
        .getAllLeaves()
        .filter((candidate) => candidate.viewType === "settings"),
    ).toHaveLength(1);
  });

  it("renders every real section and writes settings through host data", async () => {
    harness = makeHarness();
    const leaf = await mountSettingsLeaf(harness);
    const container = leaf.contentEl;
    for (const id of [
      "general",
      "appearance",
      "editor",
      "files-links",
      "hotkeys",
      "core-plugins",
      "community-plugins",
    ]) {
      expect(sectionButton(container, id), id).not.toBeNull();
    }
    for (const id of ["templates", "dailies", "tasks", "periodic-notes"]) {
      expect(sectionButton(container, id), id).not.toBeNull();
    }
    for (const id of [
      "backlinks",
      "canvas",
      "command-palette",
      "file-recovery",
      "graph",
      "quick-switcher",
    ]) {
      expect(sectionButton(container, id), id).toBeNull();
    }
    expect(heading(container)).toBe("General");
    expect(container.textContent).toContain("Automatic updates");
    expect(container.textContent).toContain("Graphics acceleration");
    expect(container.textContent).not.toContain("Core plugin enabled state");
    expect(
      container.querySelector('[data-setting-key="gpuPreference"]'),
    ).not.toBeNull();

    sectionButton(container, "appearance")!.click();
    await vi.waitFor(() => expect(heading(container)).toBe("Appearance"));
    expect(container.textContent).toContain("Base color scheme");
    expect(
      container.querySelector('[data-setting-key="gpuPreference"]'),
    ).toBeNull();

    sectionButton(container, "general")!.click();
    await vi.waitFor(() => expect(heading(container)).toBe("General"));
    const row = container.querySelector<HTMLElement>(
      '[data-setting-key="autoUpdates"]',
    )!;
    const autoUpdatesSwitch =
      row.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    expect(autoUpdatesSwitch.className).toContain(
      "relative inline-block h-5 w-9",
    );
    autoUpdatesSwitch.click();
    await vi.waitFor(() => {
      expect(harness!.settings.writes).toContainEqual(["autoUpdates", false]);
      expect(harness!.hostPresentation.settingsData.get("autoUpdates")).toBe(
        false,
      );
    });
  });

  it("filters cards and sidebar, shows tabular hit counts, and auto-jumps without losing search focus", async () => {
    harness = makeHarness();
    const leaf = await mountSettingsLeaf(harness);
    const container = leaf.contentEl;
    const input = searchInput(container);

    typeSearch(input, "vim");
    await vi.waitFor(() => expect(heading(container)).toBe("Editor"));
    expect(document.activeElement).toBe(input);
    expect(
      container.querySelector('[data-setting-key="vimMode"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-setting-key="vimMode"] mark')
        ?.textContent,
    ).toBe("Vim");
    const editorButton = sectionButton(container, "editor")!;
    expect(editorButton.getAttribute("aria-current")).toBe("true");
    expect(sectionButton(container, "general")!.hidden).toBe(true);
    const count = editorButton.querySelector<HTMLElement>("span:last-child")!;
    expect(count.textContent).toBe("1");
    expect(count.className).toContain("tabular-nums");

    typeSearch(input, "theme");
    await vi.waitFor(() => expect(heading(container)).toBe("Appearance"));
    expect(document.activeElement).toBe(input);

    const clear = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear settings search"]',
    )!;
    clear.click();
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    await vi.waitFor(() =>
      expect(sectionButton(container, "general")!.hidden).toBe(false),
    );
  });

  it("tracks dynamic core-plugin enablement and falls back to General when the active section disappears", async () => {
    harness = makeHarness();
    const leaf = await mountSettingsLeaf(harness);
    const container = leaf.contentEl;
    sectionButton(container, "core-plugins")!.click();
    await vi.waitFor(() => expect(heading(container)).toBe("Core plugins"));

    const templatesRow = findPluginRow(container, "Templates")!;
    expect(templatesRow).toBeDefined();
    templatesRow
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Open Templates settings"]',
      )!
      .click();
    await vi.waitFor(() => expect(heading(container)).toBe("Templates"));
    expect(sectionButton(container, "templates")?.getAttribute("aria-current")).toBe(
      "true",
    );

    const current = harness.hostPresentation.settingsData.get(
      "enabledPlugins",
    ) as Record<string, boolean>;
    harness.hostPresentation.settingsData.write("enabledPlugins", {
      ...current,
      templates: false,
    });
    await vi.waitFor(() => expect(heading(container)).toBe("General"));
    expect(sectionButton(container, "templates")).toBeNull();

    sectionButton(container, "core-plugins")!.click();
    await vi.waitFor(() => expect(heading(container)).toBe("Core plugins"));
    findPluginRow(container, "Templates")!
      .querySelector<HTMLButtonElement>('button[role="switch"]')!
      .click();
    await vi.waitFor(() => {
      expect(
        sectionButton(container, "templates"),
      ).not.toBeNull();
    });
    const enabled = harness.hostPresentation.settingsData.get(
      "enabledPlugins",
    ) as Record<string, boolean>;
    expect(enabled.templates).toBe(true);
  });

  it("persists activeSection through leaf view state and workspace snapshot v5", async () => {
    harness = makeHarness();
    const leaf = await mountSettingsLeaf(harness);
    const container = leaf.contentEl;
    sectionButton(container, "editor")!.click();
    await vi.waitFor(() => expect(heading(container)).toBe("Editor"));
    const view = harness.host.getMountedView(leaf.id)!;
    expect(view.getViewState?.()).toEqual({ activeSection: "editor" });
    expect(leaf.state.viewState).toMatchObject({ activeSection: "editor" });

    view.updateState?.({ viewState: { activeSection: "files-links" } });
    await vi.waitFor(() =>
      expect(heading(container)).toBe("Files and links"),
    );

    const snapshot = harness.workspace.serialize();
    const serializedLeaf = JSON.parse(JSON.stringify(snapshot)).main as {
      children: Array<{ state: { state: { viewState?: unknown } } }>;
    };
    expect(serializedLeaf.children[0]?.state.state.viewState).toEqual({
      activeSection: "files-links",
    });

    const originalLeafId = leaf.id;
    harness.cleanup();
    harness = null;
    document.body.innerHTML = "";

    harness = makeHarness(snapshot);
    const restored = harness.workspace.getLeafById(originalLeafId)!;
    document.body.appendChild(restored.contentEl);
    await vi.waitFor(() => {
      expect(heading(restored.contentEl)).toBe("Files and links");
    });
  });

  it("switches between floating two-column wide nav and narrow top bar at 720px", async () => {
    harness = makeHarness();
    const leaf = await mountSettingsLeaf(harness);
    const container = leaf.contentEl;
    const root = container.querySelector<HTMLElement>(
      "[data-basalt-settings]",
    )!;
    expect(root.dataset.settingsLayout).toBe("wide");
    expect(container.querySelector("[data-settings-nav]")).not.toBeNull();
    expect(container.querySelector("[data-settings-topbar]")).toBeNull();

    root.getBoundingClientRect = () =>
      ({
        width: 600,
        height: 600,
        top: 0,
        left: 0,
        bottom: 600,
        right: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    window.dispatchEvent(new Event("resize"));
    await vi.waitFor(() => expect(root.dataset.settingsLayout).toBe("narrow"));
    expect(container.querySelector("[data-settings-nav]")).toBeNull();
    expect(container.querySelector("[data-settings-topbar]")).not.toBeNull();
    expect(
      container.querySelector('button[aria-label="Settings section"]'),
    ).not.toBeNull();

    const agent = createAgent({ allow: () => true });
    const selectEntry = agent
      .snapshot()
      .find(
        (entry) =>
          entry.component === "select" && entry.label === "Settings section",
      );
    expect(selectEntry).toBeDefined();
    await agent.act({
      steps: [{ ref: selectEntry!.ref, action: "setOpen", args: [true] }],
    });
    const openSelect = agent
      .snapshot()
      .find(
        (entry) =>
          entry.component === "select" && entry.label === "Settings section",
      )!;
    const act = await agent.act({
      steps: [
        { ref: openSelect.ref, action: "setValue", args: ["editor"] },
      ],
    });
    expect(act.ok, JSON.stringify(act)).toBe(true);
    await vi.waitFor(() => expect(heading(container)).toBe("Editor"));

    root.getBoundingClientRect = () =>
      ({
        width: 900,
        height: 600,
        top: 0,
        left: 0,
        bottom: 600,
        right: 900,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    window.dispatchEvent(new Event("resize"));
    await vi.waitFor(() => expect(root.dataset.settingsLayout).toBe("wide"));
    expect(container.querySelector("[data-settings-nav]")).not.toBeNull();
    expect(container.querySelector("[data-settings-topbar]")).toBeNull();
    expect(heading(container)).toBe("Editor");
  });

  it("keeps settings controls agent-legible through ui_snapshot and ui_act", async () => {
    harness = makeHarness();
    const leaf = await mountSettingsLeaf(harness);
    const container = leaf.contentEl;
    const agent = createAgent({ allow: () => true });
    const snapshot = agent.snapshot();
    expect(
      snapshot.find(
        (entry) =>
          entry.component === "input" && entry.label === "Search settings",
      ),
    ).toBeDefined();
    const editorButton = snapshot.find(
      (entry) =>
        entry.component === "button" && entry.label === "Editor",
    );
    expect(editorButton).toBeDefined();
    const press = await agent.act({
      steps: [{ ref: editorButton!.ref, action: "press" }],
    });
    expect(press.ok).toBe(true);
    await vi.waitFor(() => expect(heading(container)).toBe("Editor"));

    const vimToggle = agent
      .snapshot()
      .find(
        (entry) =>
          entry.component === "switch" && entry.label === "Vim key bindings",
      );
    expect(vimToggle).toBeDefined();
    const toggle = await agent.act({
      steps: [{ ref: vimToggle!.ref, action: "setChecked", args: [true] }],
    });
    expect(toggle.ok).toBe(true);
    await vi.waitFor(() => {
      expect(harness!.hostPresentation.settingsData.get("vimMode")).toBe(true);
    });
  });
});
