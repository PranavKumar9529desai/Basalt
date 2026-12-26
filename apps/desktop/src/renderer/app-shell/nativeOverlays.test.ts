// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService, createScopeManager } from "@workspace/keybindings/pure";
import { createFakeTransport } from "../shared/app/testing";
import { createApp } from "../shared/app";
import { createHostPresentation } from "../shared/app/hostPresentation";
import { mountNativeOverlays } from "./nativeOverlays";
import { OverlayHost } from "./overlayHost";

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
