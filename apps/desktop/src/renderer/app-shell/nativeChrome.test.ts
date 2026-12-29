// @vitest-environment jsdom
import { createCommandService } from "@workspace/commands/pure";
import { EventBus, type AppHub } from "@workspace/app-api";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "../features/workspace";
import { mountLeafHeader } from "../shared/components/leafHeaderController";
import {
  clearAppRuntime,
  setAppRuntime,
} from "../shared/actions/appRuntimeRef";
import { createWorkspaceEventSink, ViewRegistry } from "../shared/app";
import { createVaultPresentation } from "../shared/app/vaultPresentation";
import { mountNativeVaultSplash } from "./hostChrome";
import { createHostSplashController } from "./hostSplash";
import { LeafHeaderHost } from "./leafHeaderHost";
import { mountVaultProfile } from "./vaultProfileController";

describe("Native shell chrome controllers", () => {
  beforeEach(() => {
    if (typeof Element.prototype.scrollIntoView !== "function") {
      Element.prototype.scrollIntoView = () => {};
    }
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    clearAppRuntime();
    document.body.innerHTML = "";
  });

  it("mounts native VaultSplash, updates indexing/error state, exposes agent actions, and cleans up", async () => {
    const agent = createAgent({ allow: () => true });
    const onOpenVault = vi.fn();
    const onCreateVault = vi.fn();
    const onImportObsidianChange = vi.fn();
    const splash = mountNativeVaultSplash({
      isIndexing: false,
      status: null,
      recentVaults: [],
      importObsidian: true,
      onOpenVault,
      onCreateVault,
      onImportObsidianChange,
    });
    document.body.appendChild(splash.element);
    await Promise.resolve();

    // First-run: Recent section is hidden and Try Sample Vault is absent.
    expect(
      splash.element
        .querySelector("[data-splash-recent]")
        ?.classList.contains("hidden"),
    ).toBe(true);
    expect(splash.element.textContent).not.toContain("Try Sample Vault");

    const snapshot = agent.snapshot();
    const openEntry = snapshot.find((e) => e.label === "Open Vault");
    const createEntry = snapshot.find((e) => e.label === "Create New Vault");
    expect(openEntry?.component).toBe("button");
    expect(createEntry?.component).toBe("button");

    const openRes = await agent.act({
      steps: [{ ref: openEntry!.ref, action: "press" }],
    });
    expect(openRes.ok).toBe(true);
    expect(onOpenVault).toHaveBeenCalledTimes(1);

    const createRes = await agent.act({
      steps: [{ ref: createEntry!.ref, action: "press" }],
    });
    expect(createRes.ok).toBe(true);
    expect(onCreateVault).toHaveBeenCalledTimes(1);

    // Keyboard shortcuts work when idle.
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "o", ctrlKey: true, bubbles: true }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "n", ctrlKey: true, bubbles: true }),
    );
    expect(onOpenVault).toHaveBeenCalledTimes(2);
    expect(onCreateVault).toHaveBeenCalledTimes(2);

    // Default-checked Obsidian import checkbox toggles cleanly.
    const checkboxBtn = splash.element.querySelector<HTMLButtonElement>(
      '[data-splash-obsidian-import] button[role="checkbox"]',
    );
    expect(checkboxBtn?.getAttribute("aria-checked")).toBe("true");
    checkboxBtn?.click();
    expect(onImportObsidianChange).toHaveBeenCalledWith(false);

    splash.update({ isIndexing: true, status: "Indexing vault…" });
    expect(splash.element.textContent).toContain("Indexing vault…");
    expect(
      splash.element.querySelector<HTMLButtonElement>(
        'button[aria-label="Open Vault"]',
      )?.disabled,
    ).toBe(true);

    splash.update({ isIndexing: false, status: "Error: Failed to open" });
    expect(splash.element.textContent).toContain("Error: Failed to open");

    splash.destroy();
    expect(
      document.body.querySelector("[data-basalt-vault-splash]"),
    ).toBeNull();
  });

  it("renders Recent vaults with quick-jump shortcuts, remove action, and collapses when empty", async () => {
    const onOpenRecentVault = vi.fn();
    const onRemoveRecentVault = vi.fn();
    const splash = mountNativeVaultSplash({
      isIndexing: false,
      status: null,
      recentVaults: [
        { id: "v1", name: "Alpha", path: "/vaults/alpha", last_opened: 200 },
        { id: "v2", name: "Beta", path: "/vaults/beta", last_opened: 100 },
      ],
      onOpenVault: vi.fn(),
      onCreateVault: vi.fn(),
      onOpenRecentVault,
      onRemoveRecentVault,
    });
    document.body.appendChild(splash.element);

    const recentSection = splash.element.querySelector("[data-splash-recent]");
    expect(recentSection?.classList.contains("hidden")).toBe(false);
    expect(recentSection?.textContent).toContain("Alpha");
    expect(recentSection?.textContent).toContain("/vaults/beta");

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "1", ctrlKey: true, bubbles: true }),
    );
    expect(onOpenRecentVault).toHaveBeenCalledWith("/vaults/alpha");

    const removeBtn = splash.element.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove Alpha from recent"]',
    );
    expect(removeBtn).not.toBeNull();
    removeBtn!.click();
    expect(onRemoveRecentVault).toHaveBeenCalledWith("v1");

    splash.update({ recentVaults: [] });
    expect(recentSection?.classList.contains("hidden")).toBe(true);
    splash.destroy();
  });

  it("supports searchable Choose theme picker with live preview, commit, and Escape revert", async () => {
    const onCommitTheme = vi.fn();
    const onPreviewTheme = vi.fn();
    const splash = mountNativeVaultSplash({
      isIndexing: false,
      status: null,
      committedThemeId: "dark",
      onOpenVault: vi.fn(),
      onCreateVault: vi.fn(),
      onCommitTheme,
      onPreviewTheme,
    });
    document.body.appendChild(splash.element);

    const trigger = splash.element.querySelector<HTMLButtonElement>(
      '[data-splash-theme-picker] button',
    );
    expect(trigger).not.toBeNull();
    trigger!.click();
    await Promise.resolve();

    const popover = document.body.querySelector<HTMLElement>(
      "[data-splash-theme-popover]",
    );
    expect(popover).not.toBeNull();

    const searchInput = popover!.querySelector<HTMLInputElement>("input");
    expect(searchInput).not.toBeNull();

    // Filter to a non-matching query shows empty state.
    searchInput!.value = "zzzz-nonexistent";
    searchInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(popover!.textContent).toContain("No matching themes");

    // Filter to Paper, preview, then Escape reverts without committing.
    searchInput!.value = "paper";
    searchInput!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(onPreviewTheme).toHaveBeenCalledWith("paper");
    popover!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(onCommitTheme).not.toHaveBeenCalled();
    expect(onPreviewTheme).toHaveBeenLastCalledWith("dark");

    // Reopen, filter to Alabaster, and commit with Enter.
    trigger!.click();
    await Promise.resolve();
    const popover2 = document.body.querySelector<HTMLElement>(
      "[data-splash-theme-popover]",
    );
    const search2 = popover2!.querySelector<HTMLInputElement>("input")!;
    search2.value = "alabaster";
    search2.dispatchEvent(new Event("input", { bubbles: true }));
    popover2!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(onCommitTheme).toHaveBeenCalledWith("light");

    splash.destroy();
  });

  it("runs post-open Obsidian import (Option A) only when checked and handles errors non-fatally", async () => {
    const planMock = vi.fn(async () => ({
      ok: true as const,
      value: { state: "pending" as const, generation: 7 },
    }));
    const applyMock = vi.fn(async () => ({
      ok: true as const,
      value: { applied: {} as Record<string, unknown> },
    }));
    const switchVault = vi.fn(async () => ({}));
    const state = {
      isIndexing: false,
      status: null as string | null,
      isCreateOpen: false,
      importObsidian: true,
      recentVaults: [],
    };
    const controller = createHostSplashController({
      state,
      endpoints: {
        queries: {
          plan_obsidian_import: planMock,
          apply_obsidian_import: applyMock,
          list_vaults: vi.fn(async () => ({ ok: true as const, value: [] })),
          remove_vault: vi.fn(async () => ({ ok: true as const, value: true })),
        },
        hostCommands: {
          open_vault_dialog: vi.fn(async () => ({
            ok: true as const,
            value: "/vaults/my-obsidian-vault",
          })),
        },
      } as never,
      syncView: vi.fn(),
      isSplashActive: () => false,
      switchVault,
      createNewVault: vi.fn(),
    });

    await controller.openVault();
    expect(switchVault).toHaveBeenCalledWith("/vaults/my-obsidian-vault");
    expect(planMock).toHaveBeenCalledWith({ force: false });
    expect(applyMock).toHaveBeenCalledWith({
      expected_generation: 7,
      force: false,
    });

    // When unchecked, skip import completely.
    planMock.mockClear();
    applyMock.mockClear();
    controller.setImportObsidian(false);
    await controller.openVaultPath("/vaults/plain");
    expect(planMock).not.toHaveBeenCalled();
    expect(applyMock).not.toHaveBeenCalled();

    // Non-fatal import error does not reject openVaultPath.
    const warn = vi.fn();
    controller.setImportObsidian(true);
    planMock.mockRejectedValueOnce(new Error("boom"));
    const c2 = createHostSplashController({
      state: { ...state, importObsidian: true },
      endpoints: {
        queries: {
          plan_obsidian_import: planMock,
          apply_obsidian_import: applyMock,
        },
        hostCommands: {},
      } as never,
      syncView: vi.fn(),
      isSplashActive: () => false,
      switchVault,
      createNewVault: vi.fn(),
      onImportWarning: warn,
    });
    await expect(c2.openVaultPath("/vaults/flaky")).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);

    // Applied report settings are forwarded to host settings merge & prompt cleared.
    const onAppliedSettings = vi.fn();
    const onClearOnboardingPrompt = vi.fn();
    planMock.mockResolvedValueOnce({
      ok: true as const,
      value: { state: "pending" as const, generation: 9 },
    });
    applyMock.mockResolvedValueOnce({
      ok: true as const,
      value: { applied: { theme: "paper" } },
    });
    const c3 = createHostSplashController({
      state: { ...state, importObsidian: true },
      endpoints: {
        queries: {
          plan_obsidian_import: planMock,
          apply_obsidian_import: applyMock,
        },
        hostCommands: {},
      } as never,
      syncView: vi.fn(),
      isSplashActive: () => false,
      switchVault,
      createNewVault: vi.fn(),
      onAppliedSettings,
      onClearOnboardingPrompt,
    });
    await c3.openVaultPath("/vaults/obsidian-merge");
    expect(onAppliedSettings).toHaveBeenCalledWith({ theme: "paper" });
    expect(onClearOnboardingPrompt).toHaveBeenCalledTimes(1);
  });

  it("exposes theme options to UI SDK agent snapshot and supports Arrow key preview", async () => {
    const agent = createAgent({ allow: () => true });
    const onPreviewTheme = vi.fn();
    const onCommitTheme = vi.fn();
    const splash = mountNativeVaultSplash({
      isIndexing: false,
      status: null,
      committedThemeId: "dark",
      onOpenVault: vi.fn(),
      onCreateVault: vi.fn(),
      onPreviewTheme,
      onCommitTheme,
    });
    document.body.appendChild(splash.element);

    const trigger = splash.element.querySelector<HTMLButtonElement>(
      "[data-splash-theme-picker] button",
    )!;
    // Closed trigger supports ArrowDown to open and live-preview next theme.
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    await Promise.resolve();
    expect(onPreviewTheme).toHaveBeenCalledWith("espresso");

    const snapshot = agent.snapshot();
    const optionEntry = snapshot.find((e) => e.label === "Alabaster");
    expect(optionEntry).toBeDefined();
    await agent.act({ steps: [{ ref: optionEntry!.ref, action: "press" }] });
    expect(onCommitTheme).toHaveBeenCalledWith("light");

    splash.destroy();
  });

  it("suppresses launcher shortcuts inside inputs, Shift+key, and reports drop errors", async () => {
    const onOpenVault = vi.fn();
    const onDropError = vi.fn();
    const splash = mountNativeVaultSplash({
      isIndexing: false,
      status: null,
      onOpenVault,
      onCreateVault: vi.fn(),
      onDropError,
    });
    document.body.appendChild(splash.element);

    // Shift+Ctrl+O leaves Open Vault uncalled.
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "O",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(onOpenVault).not.toHaveBeenCalled();

    // Input focus suppresses launcher shortcut.
    const inp = document.createElement("input");
    splash.element.appendChild(inp);
    inp.dispatchEvent(
      new KeyboardEvent("keydown", { key: "o", ctrlKey: true, bubbles: true }),
    );
    expect(onOpenVault).not.toHaveBeenCalled();

    // Non-folder drop calls onDropError.
    const dropEvent = new Event("drop", { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(dropEvent, "dataTransfer", {
      value: {
        files: [new File(["hi"], "readme.md", { type: "text/markdown" })],
        items: [],
      },
    });
    splash.element.dispatchEvent(dropEvent);
    expect(onDropError).toHaveBeenCalledWith("Only a folder can be opened as a vault.");
    expect(splash.element.textContent).toContain("Only a folder can be opened as a vault.");

    splash.destroy();
  });

  it("mounts native LeafHeader with breadcrumbs, inline rename, mode toggle, and actions menu", async () => {
    const workspace = new Workspace();
    workspace.hydrate({
      version: 5,
      main: {
        id: "pane-main",
        type: "tabs",
        currentTab: 0,
        children: [
          {
            id: "leaf-1",
            type: "leaf",
            state: { type: "markdown", state: { path: "folder/sub/note.md" } },
          },
        ],
      },
      left: {
        id: "sidedock-left",
        type: "split",
        direction: "vertical",
        collapsed: true,
        width: 280,
        children: [],
      },
      right: {
        id: "sidedock-right",
        type: "split",
        direction: "vertical",
        collapsed: true,
        width: 280,
        children: [],
      },
      active: "leaf-1",
    });

    const presentation = createVaultPresentation();
    setAppRuntime({
      app: { presentation } as never,
      workspace,
      vaultPath: "/vault",
      flush: async () => "clean",
      dispose: () => {},
    });
    const leaf = workspace.getLeafById("leaf-1")!;
    const onRevealFolder = vi.fn();
    const renameNote = vi.fn(async () => ({
      ok: true as const,
      path: "folder/sub/updated.md",
    }));
    const header = mountLeafHeader({
      leaf,
      workspace,
      headerKey: "h1",
      canRename: true,
      canToggleMode: true,
      renameNote,
      onRevealFolder,
    });
    document.body.appendChild(header.element);

    const path = header.element.querySelector<HTMLElement>(
      "[data-basalt-leaf-path]",
    );
    expect(path?.textContent).toBe("folder/sub/note");
    expect(header.element.textContent).not.toContain("Vault");

    // Breadcrumb reveal
    const folderBtn = header.element.querySelector<HTMLButtonElement>(
      'button[aria-label="Folder folder"]',
    );
    expect(folderBtn).not.toBeNull();
    folderBtn!.click();
    expect(onRevealFolder).toHaveBeenCalledWith("folder");

    // Mode toggle updates leaf state
    const modeBtn = header.element.querySelector<HTMLButtonElement>(
      'button[aria-label="Reading view"]',
    );
    expect(modeBtn).not.toBeNull();
    modeBtn!.click();
    expect(leaf.state.viewMode).toBe("reading");
    expect(
      header.element.querySelector('button[aria-label="Edit note"]'),
    ).not.toBeNull();

    // Inline rename commit with Enter
    const titleBtn = header.element.querySelector<HTMLButtonElement>(
      'button[aria-label^="Rename "]',
    );
    expect(titleBtn).not.toBeNull();
    titleBtn!.click();
    const input = header.element.querySelector<HTMLInputElement>(
      'input[aria-label="Note title"]',
    );
    expect(input).not.toBeNull();
    input!.value = "updated";
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    input!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    await vi.waitFor(() => {
      expect(renameNote).toHaveBeenCalledWith(
        { id: "leaf-1", path: "folder/sub/note.md" },
        "updated",
      );
    });

    // Actions menu opens and toggles pin
    const menuTrigger = header.element.querySelector<HTMLButtonElement>(
      'button[aria-label="View actions"]',
    );
    expect(menuTrigger).not.toBeNull();
    menuTrigger!.click();
    await Promise.resolve();
    const pinItem = [
      ...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find((el) => el.textContent?.includes("Pin tab"));
    expect(pinItem).toBeDefined();
    pinItem!.click();
    expect(leaf.pinned).toBe(true);

    header.destroy();
    expect(header.element.parentElement).toBeNull();
    workspace.dispose();
  });

  it("mounts native leaf headers on live workspace leaves with history controls", async () => {
    const events = new EventBus();
    const views = new ViewRegistry();
    views.register({
      type: "markdown",
      name: "Markdown",
      canRename: true,
      canToggleMode: true,
    });
    views.register({ type: "file-explorer", name: "Files" });
    views.register({ type: "empty", name: "New tab" });
    views.register({ type: "folder", name: "Folder" });
    views.register({
      type: "canvas",
      name: "Canvas",
      headerMode: "overlay",
      leafSurface: "canvas",
      canRename: true,
    });
    const workspace = new Workspace({
      views,
      events: createWorkspaceEventSink(events),
    });
    workspace.hydrate({
      version: 5,
      main: {
        id: "pane-main",
        type: "tabs",
        currentTab: 0,
        children: [
          {
            id: "leaf-1",
            type: "leaf",
            state: { type: "markdown", state: { path: "folder/sub/note.md" } },
          },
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
        width: 280,
        children: [],
      },
      active: "leaf-1",
    });

    const presentation = createVaultPresentation();
    const app = { events, views, presentation, workspace } as unknown as AppHub;
    setAppRuntime({
      app,
      workspace,
      vaultPath: "/vault",
      flush: async () => "clean",
      dispose: () => {},
    } as never);

    const renameNote = vi.fn(async () => ({
      ok: true as const,
      path: "folder/sub/updated.md",
    }));
    const onRevealFolder = vi.fn();
    const host = new LeafHeaderHost({
      app,
      workspace,
      renameNote,
      onRevealFolder,
    });

    const leaf = workspace.getLeafById("leaf-1")!;
    expect(leaf.containerEl.dataset.leafSurface).toBe("editor");
    expect(leaf.tabHeaderEl.dataset.leafSurface).toBe("editor");
    const header = leaf.viewHeaderEl.querySelector<HTMLElement>(
      "[data-basalt-leaf-header]",
    );
    expect(header).not.toBeNull();
    expect(host.isMounted("leaf-1")).toBe(true);
    expect(
      leaf.viewHeaderEl.querySelector(".view-header-fallback"),
    ).not.toBeNull();

    const back = header!.querySelector<HTMLButtonElement>(
      'button[aria-label="Navigate back"]',
    )!;
    const forward = header!.querySelector<HTMLButtonElement>(
      'button[aria-label="Navigate forward"]',
    )!;
    expect(back).not.toBeNull();
    expect(forward).not.toBeNull();
    expect(back.hasAttribute("data-disabled")).toBe(true);
    expect(forward.hasAttribute("data-disabled")).toBe(true);

    leaf.navigate({
      viewType: "markdown",
      state: { path: "folder/sub/second.md" },
    });
    expect(back.hasAttribute("data-disabled")).toBe(false);
    expect(forward.hasAttribute("data-disabled")).toBe(true);
    back.click();
    expect(leaf.state.path).toBe("folder/sub/note.md");
    expect(forward.hasAttribute("data-disabled")).toBe(false);
    forward.click();
    expect(leaf.state.path).toBe("folder/sub/second.md");

    const folderButton = header!.querySelector<HTMLButtonElement>(
      'button[aria-label="Folder folder"]',
    );
    expect(folderButton).not.toBeNull();
    folderButton!.click();
    expect(onRevealFolder).toHaveBeenCalledWith("folder");

    const explorer = workspace.ensureSideLeaf("left", "file-explorer", {});
    expect(
      explorer.viewHeaderEl.querySelector("[data-basalt-leaf-header]"),
    ).toBeNull();
    expect(host.isMounted(explorer.id)).toBe(false);

    const empty = workspace.getLeaf({ viewType: "empty", newTab: true });
    const folder = workspace.getLeaf({
      viewType: "folder",
      state: { path: "folder://sub" },
      newTab: true,
    });
    expect(
      empty.viewHeaderEl.querySelector("[data-basalt-leaf-header]"),
    ).toBeNull();
    expect(
      folder.viewHeaderEl.querySelector("[data-basalt-leaf-header]"),
    ).toBeNull();
    expect(empty.containerEl.dataset.leafHeader).toBe("hidden");
    expect(folder.containerEl.dataset.leafHeader).toBe("hidden");

    const canvas = workspace.getLeaf({
      viewType: "canvas",
      state: { path: "boards/plan.canvas" },
      newTab: true,
    });
    expect(canvas.containerEl.dataset.leafHeader).toBe("overlay");
    expect(canvas.containerEl.dataset.leafSurface).toBe("canvas");
    expect(canvas.tabHeaderEl.dataset.leafSurface).toBe("canvas");
    const canvasHeader = canvas.viewHeaderEl.querySelector<HTMLElement>(
      "[data-basalt-leaf-header]",
    );
    expect(canvasHeader).not.toBeNull();
    expect(canvasHeader!.dataset.leafHeaderMode).toBe("overlay");
    expect(
      canvasHeader!.querySelector("[data-basalt-leaf-title-row]"),
    ).not.toBeNull();
    expect(
      canvasHeader!.querySelector('button[aria-label^="Rename "]'),
    ).not.toBeNull();
    expect(
      canvasHeader!.querySelector("[data-basalt-leaf-history]"),
    ).not.toBeNull();
    expect(
      canvasHeader!.querySelector("[data-basalt-leaf-actions]"),
    ).not.toBeNull();

    host.dispose();
    expect(host.mountedCount).toBe(0);
    expect(
      leaf.viewHeaderEl.querySelector("[data-basalt-leaf-header]"),
    ).toBeNull();
    expect(
      leaf.viewHeaderEl.querySelector(".view-header-fallback"),
    ).not.toBeNull();

    workspace.dispose();
    presentation.dispose();
    views.dispose();
    events.clear();
  });

  it("mounts native VaultProfile, lists vaults lazily on open, switches vault, and cleans up", async () => {
    const commands = createCommandService();
    const execSpy = vi.spyOn(commands, "execute").mockReturnValue(true);
    const onSwitchVault = vi.fn(async () => true);
    const listVaults = vi.fn(async () => ({
      ok: true as const,
      value: [
        { id: "a", path: "/vaults/a", name: "Alpha", last_opened: 2 },
        { id: "b", path: "/vaults/b", name: "Beta", last_opened: 1 },
      ],
    }));

    const profile = mountVaultProfile({
      vaultPath: "/vaults/a",
      commands,
      endpoints: { queries: { list_vaults: listVaults } } as never,
      onSwitchVault,
    });
    document.body.appendChild(profile.element);

    expect(listVaults).not.toHaveBeenCalled();
    const switcherBtn = profile.element.querySelector<HTMLButtonElement>(
      'button[aria-label="Switch vault (a)"]',
    );
    expect(switcherBtn).not.toBeNull();
    switcherBtn!.click();

    await vi.waitFor(() => {
      expect(listVaults).toHaveBeenCalledTimes(1);
      expect(document.body.textContent).toContain("Beta");
    });

    const betaItem = [
      ...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find((el) => el.textContent?.includes("Beta"));
    betaItem!.click();
    await vi.waitFor(() => {
      expect(onSwitchVault).toHaveBeenCalledWith("/vaults/b");
    });

    const settingsBtn = profile.element.querySelector<HTMLButtonElement>(
      'button[aria-label="Open settings"]',
    );
    settingsBtn!.click();
    expect(execSpy).toHaveBeenCalledWith("app:open-settings");

    profile.destroy();
    expect(document.body.querySelector("[data-vault-profile]")).toBeNull();
    commands.dispose();
  });
});
