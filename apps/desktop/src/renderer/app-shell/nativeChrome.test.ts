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
    const splash = mountNativeVaultSplash({
      isIndexing: false,
      status: null,
      onOpenVault,
      onCreateVault,
    });
    document.body.appendChild(splash.element);
    await Promise.resolve();

    const snapshot = agent.snapshot();
    const openEntry = snapshot.find((e) => e.label === "Open Existing Vault");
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

    splash.update({ isIndexing: true, status: "Indexing vault…" });
    expect(splash.element.textContent).toContain("Indexing vault…");
    expect(
      splash.element.querySelector<HTMLButtonElement>(
        'button[aria-label="Open Existing Vault"]',
      )?.disabled,
    ).toBe(true);

    splash.update({ isIndexing: false, status: "Error: Failed to open" });
    expect(splash.element.textContent).toContain("Error: Failed to open");

    splash.destroy();
    expect(
      document.body.querySelector("[data-basalt-vault-splash]"),
    ).toBeNull();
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
