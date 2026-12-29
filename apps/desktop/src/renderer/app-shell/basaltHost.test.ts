// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAppRuntime } from "../shared/actions/appRuntimeRef";
import { createFakeTransport, type FakeTransport } from "../shared/app/testing";
import { EARLY_IPC_HANDOFF_KEY } from "../shared/session/bootTransport";
import { getActiveBasaltHost } from "../shared/session/hostRef";
import { useVaultSwitchStore } from "../shared/session/vaultSwitch";
import type { BootResult } from "../features/vault";
import type { AppUpdateSnapshot } from "@workspace/platform";
import { BasaltHost, type BasaltHostState } from "./basaltHost";
import type { VendorEscapeRoot } from "./vendorEscapeRoot";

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
    await vi.waitFor(() => {
      expect(rootEl.querySelector("[data-basalt-vault-splash]")).not.toBeNull();
    });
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

    const resetBtn = await vi.waitFor(() => {
      const btn = rootEl.querySelector<HTMLButtonElement>(
        'button[aria-label="Reset workspace layout"]',
      );
      expect(btn).not.toBeNull();
      return btn!;
    });
    resetBtn.click();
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

  it("blocks requestClose when flush fails and restores active state when flush succeeds", async () => {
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
    expect(host.state.get()).toBe("active");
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
      await vi.waitFor(() => {
        expect(rootEl.querySelector("[data-basalt-vault-splash]")).not.toBeNull();
      });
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
    await vi.waitFor(() => {
      expect(rootEl.querySelector("[data-basalt-vault-splash]")).not.toBeNull();
    });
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

  it("owns host-lifetime update state across vault switches, syncs autoCheckUpdates, and runs app:check-for-updates", async () => {
    const escape = createMockEscapeRoot();
    const updateSnapshot = (
      overrides: Partial<AppUpdateSnapshot> = {},
    ): AppUpdateSnapshot => ({
      status: "idle",
      currentVersion: "1.0.0",
      availableVersion: null,
      releaseDate: null,
      releaseNotes: null,
      releaseUrl: null,
      progress: null,
      error: null,
      autoCheckUpdates: true,
      canAutoInstall: true,
      supported: true,
      ...overrides,
    });
    const releaseUrl =
      "https://github.com/PranavKumar9529desai/Basalt/releases/tag/v2.2.0";
    transport.setResult(
      "boot",
      makeBoot({
        vault_path: "/vaults/a",
        settings: { theme: "dark", fontSize: 14, autoCheckUpdates: false },
      }),
    );
    transport.setResult(
      "set_vault",
      makeBoot({
        vault_path: "/vaults/b",
        settings: { theme: "dark", fontSize: 14, autoCheckUpdates: false },
      }),
    );
    transport.setResult("get_vault_tree", new Uint8Array());
    transport.setResult("host_update_get_state", updateSnapshot());
    transport.setResult(
      "host_update_set_auto_check",
      (args: Record<string, unknown> | undefined) =>
        updateSnapshot({ autoCheckUpdates: args?.enabled !== false }),
    );
    transport.setResult(
      "host_update_check",
      updateSnapshot({
        status: "available",
        availableVersion: "2.2.0",
        releaseUrl,
      }),
    );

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
    const updates = host.updates;
    expect(updates).toBeDefined();
    expect(host.runtime!.app.updates).toBe(updates);
    await vi.waitFor(() => {
      expect(host!.updates.getState().autoCheckUpdates).toBe(false);
    });

    const firstSlot = host.runtime!.workspace.leftRibbon.updateSlotEl;
    const firstIndicator = await vi.waitFor(() => {
      const el = firstSlot.querySelector<HTMLButtonElement>(
        "[data-basalt-update-indicator]",
      );
      expect(el).not.toBeNull();
      return el!;
    });
    expect(firstIndicator.hidden).toBe(true);

    await host.switchVault("/vaults/b");
    expect(host.updates).toBe(updates);
    const nextSlot = host.runtime!.workspace.leftRibbon.updateSlotEl;
    const nextIndicator = await vi.waitFor(() => {
      const el = nextSlot.querySelector<HTMLButtonElement>(
        "[data-basalt-update-indicator]",
      );
      expect(el).not.toBeNull();
      return el!;
    });

    transport.emit(
      "app://update-state",
      updateSnapshot({
        status: "available",
        availableVersion: "2.2.0",
        releaseUrl,
      }),
    );
    expect(host.updates.getState().status).toBe("available");
    expect(nextIndicator.hidden).toBe(false);

    expect(host.commands.hasCommand("app:check-for-updates")).toBe(true);
    host.commands.execute("app:check-for-updates");
    await vi.waitFor(() => {
      expect(transport.callsTo("host_update_check")).toHaveLength(1);
      expect(
        host!.overlayHost.notices.notices
          .get()
          .map((notice) => notice.message),
      ).toContain("Update v2.2.0 available");
    });

    await host.settings.set("autoCheckUpdates", true);
    await vi.waitFor(() => {
      expect(
        transport.callsTo("host_update_set_auto_check").at(-1)?.args,
      ).toEqual({ enabled: true });
    });
  });

  it("maintains the returning-vault hint and avoids prefetching hostVaultLoader on splash boot", async () => {
    const store = new Map<string, string>();
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      window,
      "localStorage",
    );
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, String(value));
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });
    try {
      window.localStorage.removeItem("basalt:last-vault-hint");
      const escape = createMockEscapeRoot();
      transport.setResult("boot", makeBoot({ vault_path: null, status: "no_vault" }));
      host = new BasaltHost({
        rootEl,
        transport,
        listen: transport.listen,
        loadVendorEscapeRoot: escape.load,
        runContributions: vi.fn(),
        schedulePreloads: vi.fn(),
        writeReport: vi.fn(),
      });
      const loadSpy = vi.spyOn(
        host as unknown as { loadVaultModule(): Promise<unknown> },
        "loadVaultModule",
      );
      await host.boot();
      await vi.waitFor(() => {
        expect(rootEl.querySelector("[data-basalt-vault-splash]")).not.toBeNull();
      });
      expect(loadSpy).not.toHaveBeenCalled();
      expect(window.localStorage.getItem("basalt:last-vault-hint")).toBeNull();
      host.dispose();

      window.localStorage.setItem("basalt:last-vault-hint", "1");
      let resolveBoot!: (value: BootResult) => void;
      const deferredBoot = new Promise<BootResult>((resolve) => {
        resolveBoot = resolve;
      });
      (window as unknown as Record<string, unknown>)[EARLY_IPC_HANDOFF_KEY] = {
        bootPromise: deferredBoot,
        treePromise: Promise.resolve(null),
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
      const prefetchSpy = vi.spyOn(
        host as unknown as { loadVaultModule(): Promise<unknown> },
        "loadVaultModule",
      );
      const bootTask = host.boot();
      // Speculative prefetch started BEFORE `boot` resolved.
      expect(prefetchSpy).toHaveBeenCalledTimes(1);
      resolveBoot(makeBoot({ vault_path: null, status: "no_vault" }));
      await bootTask;
      expect(window.localStorage.getItem("basalt:last-vault-hint")).toBeNull();
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(window, "localStorage", originalDescriptor);
      } else {
        delete (window as unknown as { localStorage?: unknown }).localStorage;
      }
    }
  });

  it("splits vault boot into synchronous Phase A and post-paint Phase B", async () => {
    const escape = createMockEscapeRoot();
    const runContributions = vi.fn();
    const schedulePreloads = vi.fn();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/two-phase" }));
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions,
      schedulePreloads,
      writeReport: vi.fn(),
    });

    await host.boot();

    // Phase A ran synchronously before returning.
    expect(host.state.get()).toBe("active");
    expect(host.runtime?.workspace.layoutReady).toBe(true);
    expect(rootEl.querySelector("[data-basalt-workspace-frame]")).not.toBeNull();
    // Phase B has not run yet.
    expect(runContributions).not.toHaveBeenCalled();
    expect(schedulePreloads).not.toHaveBeenCalled();
    expect(
      host.runtime!.workspace.leftRibbon.updateSlotEl.querySelector(
        "[data-basalt-update-indicator]",
      ),
    ).toBeNull();

    // Post-paint Phase B completes contributions, active chrome, and preloads.
    await vi.waitFor(() => {
      expect(runContributions).toHaveBeenCalledTimes(1);
      expect(schedulePreloads).toHaveBeenCalledTimes(1);
      expect(
        host!.runtime!.workspace.leftRibbon.updateSlotEl.querySelector(
          "[data-basalt-update-indicator]",
        ),
      ).not.toBeNull();
    });
  });

  it("flushes pending Phase B synchronously on early keydown", async () => {
    const escape = createMockEscapeRoot();
    const runContributions = vi.fn();
    const schedulePreloads = vi.fn();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/keydown" }));
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions,
      schedulePreloads,
      writeReport: vi.fn(),
    });

    await host.boot();
    expect(runContributions).not.toHaveBeenCalled();

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }),
    );
    // Synchronous flush happened inside the capture keydown listener; lazy chrome mounts right after.
    expect(runContributions).toHaveBeenCalledTimes(1);
    expect(schedulePreloads).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(
        host!.runtime!.workspace.leftRibbon.updateSlotEl.querySelector(
          "[data-basalt-update-indicator]",
        ),
      ).not.toBeNull();
    });
  });

  it("cancels pending Phase B cleanly on early dispose and switchVault", async () => {
    const escape = createMockEscapeRoot();
    const runContributions = vi.fn();
    const schedulePreloads = vi.fn();
    transport.setResult("boot", makeBoot({ vault_path: "/vaults/a" }));
    transport.setResult("set_vault", makeBoot({ vault_path: "/vaults/b" }));
    transport.setResult("get_vault_tree", new Uint8Array());
    host = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions,
      schedulePreloads,
      writeReport: vi.fn(),
    });

    await host.boot();
    expect(runContributions).not.toHaveBeenCalled();

    // Early switch cancels vault A's Phase B and runs Phase B once for vault B.
    const nextRuntime = await host.switchVault("/vaults/b");
    expect(nextRuntime.vaultPath).toBe("/vaults/b");
    await vi.waitFor(() => {
      expect(schedulePreloads).toHaveBeenCalledTimes(1);
    });
    expect(runContributions).toHaveBeenCalledTimes(1);
    host.dispose();
    host = null;

    // Early dispose cancels pending Phase B without running it.
    const runContributions2 = vi.fn();
    const schedulePreloads2 = vi.fn();
    const host2 = new BasaltHost({
      rootEl,
      transport,
      listen: transport.listen,
      loadVendorEscapeRoot: escape.load,
      runContributions: runContributions2,
      schedulePreloads: schedulePreloads2,
      writeReport: vi.fn(),
    });
    await host2.boot();
    expect(runContributions2).not.toHaveBeenCalled();
    host2.dispose();
    await new Promise((r) => setTimeout(r, 30));
    expect(runContributions2).not.toHaveBeenCalled();
    expect(schedulePreloads2).not.toHaveBeenCalled();
  });
});
