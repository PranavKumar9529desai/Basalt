// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService, createScopeManager } from "@workspace/keybindings/pure";
import { createFakeTransport } from "../shared/app/testing";
import { createApp } from "../shared/app";
import { createHostPresentation } from "../shared/app/hostPresentation";
import { mountNativeOverlays } from "./nativeOverlays";
import { OverlayHost } from "./overlayHost";

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
});

describe("mountNativeOverlays command palette lifecycle", () => {
  let hostPresentation: ReturnType<typeof createHostPresentation> | null = null;

  afterEach(() => {
    hostPresentation?.dispose();
    hostPresentation = null;
    document.body.innerHTML = "";
  });

  it("registers command-palette overlay eagerly while active and cleans up on dispose", () => {
    const transport = createFakeTransport();
    const app = createApp({
      directTransport: transport,
      listen: transport.listen,
      focusTarget: null,
      visibilityTarget: null,
    });
    hostPresentation = createHostPresentation();
    const useCommandPaletteStore = hostPresentation.commandPalette;
    const overlayHost = new OverlayHost(document.body);
    const keymap = createKeybindingService({
      commands: createCommandService(),
      scopeManager: createScopeManager(),
    });

    const dispose = mountNativeOverlays({
      app,
      services: {
        endpoints: app.endpoints,
        directTransport: app.directTransport,
        documentAuthority: app.documentAuthority,
        vaultPath: "/vault",
        openNote: () => {},
        getActiveNote: () => null,
        onActiveNoteChanged: () => () => {},
        isActiveEditorLeaf: () => false,
        getOpenTabIds: () => new Set(),
        getOpenTabPaths: () => new Set(),
        getTabInfo: () => null,
        onTabStructureChanged: () => () => {},
        onFileChanged: () => () => {},
        onVaultLinksChanged: () => () => {},
        onVaultChanged: () => () => {},
        onVaultTreeChanged: () => () => {},
        scheduleWorkspaceSave: () => {},
        openSearch: () => {},
        getEditorSettings: () => ({
          tabSize: "2",
          autoPairBrackets: true,
          showLineNumbers: false,
          readableLineLength: true,
          foldHeading: true,
          foldIndent: true,
          showFloatingToolbar: false,
          showInsertPlaceholder: false,
          spellcheck: true,
        }),
        onEditorSettingsChanged: () => () => {},
        renameNote: async () => true,
        resolveAsset: () => null,
        openInSystem: () => {},
        showNotice: () => {},
        viewStates: app.viewStates,
        graphSessions: app.graphSessions,
        views: app.views,
      } as never,
      overlayHost,
      previewDeps: {} as never,
      keymap,
      hostPresentation,
    });

    const hasPalette = () =>
      overlayHost.getOverlays().some((entry) => entry.kind === "command-palette");
    try {
      expect(hasPalette()).toBe(false);

      useCommandPaletteStore.getState().openPalette("commands");
      expect(hasPalette()).toBe(true);

      useCommandPaletteStore.getState().closePalette();
      expect(hasPalette()).toBe(false);

      useCommandPaletteStore.getState().openPalette("commands");
      expect(hasPalette()).toBe(true);
    } finally {
      dispose();
      keymap.dispose();
      overlayHost.dispose();
      app.dispose();
    }

    expect(hasPalette()).toBe(false);
    useCommandPaletteStore.getState().openPalette("commands");
    expect(hasPalette()).toBe(false);
  });
});

describe("mountNativeOverlays modal keybinding isolation", () => {
  it("blocks background shortcuts and closes each modal type with Escape", () => {
    const transport = createFakeTransport();
    const app = createApp({
      directTransport: transport,
      listen: transport.listen,
      focusTarget: null,
      visibilityTarget: null,
    });
    const hostPresentation = createHostPresentation();
    const keymap = createKeybindingService({
      commands: createCommandService(),
      scopeManager: createScopeManager(),
    });
    const overlayHost = new OverlayHost(document.body, { keymap });
    let backgroundCalls = 0;
    keymap.registerAction("test.background", () => {
      backgroundCalls += 1;
    });
    keymap.register({ key: "CmdOrCtrl+P", action: "test.background" });

    const dispose = mountNativeOverlays({
      app,
      services: {
        endpoints: app.endpoints,
        directTransport: app.directTransport,
        documentAuthority: app.documentAuthority,
        vaultPath: "/vault",
        openNote: () => {},
        getActiveNote: () => null,
        onActiveNoteChanged: () => () => {},
        isActiveEditorLeaf: () => false,
        getOpenTabIds: () => new Set(),
        getOpenTabPaths: () => new Set(),
        getTabInfo: () => null,
        onTabStructureChanged: () => () => {},
        onFileChanged: () => () => {},
        onVaultLinksChanged: () => () => {},
        onVaultChanged: () => () => {},
        onVaultTreeChanged: () => () => {},
        scheduleWorkspaceSave: () => {},
        openSearch: () => {},
        getEditorSettings: () => ({
          tabSize: "2",
          autoPairBrackets: true,
          showLineNumbers: false,
          readableLineLength: true,
          foldHeading: true,
          foldIndent: true,
          showFloatingToolbar: false,
          showInsertPlaceholder: false,
          spellcheck: true,
        }),
        onEditorSettingsChanged: () => () => {},
        renameNote: async () => true,
        resolveAsset: () => null,
        openInSystem: () => {},
        showNotice: () => {},
        viewStates: app.viewStates,
        graphSessions: app.graphSessions,
        views: app.views,
      } as never,
      overlayHost,
      previewDeps: {} as never,
      keymap,
      hostPresentation,
    });

    const modals = [
      {
        kind: "command-palette",
        open: () => hostPresentation.commandPalette.getState().openPalette(),
        closed: () => !hostPresentation.commandPalette.getState().open,
      },
      {
        kind: "search",
        open: () => app.search.setState({ isSearchOpen: true }),
        closed: () => !app.search.getState().isSearchOpen,
      },
      {
        kind: "quick-switcher",
        open: () => app.search.setState({ isSwitcherOpen: true }),
        closed: () => !app.search.getState().isSwitcherOpen,
      },
      {
        kind: "settings",
        open: () => hostPresentation.settingsModal.getState().open(),
        closed: () => !hostPresentation.settingsModal.getState().isOpen,
      },
      {
        kind: "export",
        open: () =>
          app.presentation.exportStore
            .getState()
            .open("# Note", "note", "note.md"),
        closed: () => !app.presentation.exportStore.getState().isOpen,
      },
      {
        kind: "template-picker",
        open: () =>
          app.presentation.templates.picker.setState({ isOpen: true }),
        closed: () => !app.presentation.templates.picker.getState().isOpen,
      },
    ] as const;

    try {
      for (const modal of modals) {
        backgroundCalls = 0;
        modal.open();
        expect(overlayHost.getTopOverlay()?.kind, modal.kind).toBe(modal.kind);
        expect(keymap.getContext().modalOpen, modal.kind).toBe(true);

        const shortcut = new KeyboardEvent("keydown", {
          key: "p",
          metaKey: true,
          bubbles: true,
          cancelable: true,
        });
        expect(keymap.handleKeydown(shortcut), modal.kind).toBe(false);
        expect(backgroundCalls, modal.kind).toBe(0);

        const escape = new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        });
        expect(keymap.handleKeydown(escape), modal.kind).toBe(true);
        expect(modal.closed(), modal.kind).toBe(true);
        expect(overlayHost.getOverlays(), modal.kind).toEqual([]);
        expect(keymap.getContext().modalOpen, modal.kind).toBe(false);
      }
    } finally {
      dispose();
      keymap.dispose();
      overlayHost.dispose();
      hostPresentation.dispose();
      app.dispose();
    }
  });
});
