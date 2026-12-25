import { type ReactElement } from "react";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService } from "@workspace/keybindings/pure";
import { KeybindingProvider } from "@workspace/keybindings/react";
import { StatusBar } from "./StatusBar";
import { useSettingsStore } from "../features/settings";
import { useEditorStatusStore } from "../features/editor";
import { createApp } from "../shared/app";
import { createFakeTransport } from "../shared/app/testing";
import { clearAppRuntime } from "../shared/actions/appRuntimeRef";
import {
  openTabForTest,
  resetTestWorkspace,
} from "../shared/commands/testUtils";

const keybindingService = createKeybindingService({
  commands: createCommandService(),
});

function renderStatusBar(element: ReactElement) {
  return render(
    <KeybindingProvider service={keybindingService}>
      {element}
    </KeybindingProvider>,
  );
}

function openNote(path: string) {
  resetTestWorkspace();
  openTabForTest({ path, viewType: "markdown" });
}

describe("<StatusBar />", () => {
  afterEach(() => {
    clearAppRuntime();
  });

  beforeEach(() => {
    useEditorStatusStore.setState({ docStats: null, selectionStats: null });
  });

  it("renders without infinite loop and shows default ready state", () => {
    renderStatusBar(<StatusBar />);
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("renders live word count and character count for active note", () => {
    openNote("test.md");
    useEditorStatusStore
      .getState()
      .setDocStats({ words: 1250, characters: 8400 });

    renderStatusBar(<StatusBar />);
    expect(screen.getByText("1,250 words")).toBeInTheDocument();
    expect(screen.getByText("8,400 characters")).toBeInTheDocument();
  });

  it("shows document totals when the selection is empty", () => {
    openNote("test.md");
    useEditorStatusStore
      .getState()
      .setDocStats({ words: 1250, characters: 8400 });
    useEditorStatusStore.getState().setSelectionStats(null);

    renderStatusBar(<StatusBar />);
    expect(screen.getByText("1,250 words")).toBeInTheDocument();
    expect(screen.getByText("8,400 characters")).toBeInTheDocument();
  });

  it("shows selection counts when the selection is non-empty", () => {
    openNote("test.md");
    useEditorStatusStore
      .getState()
      .setSelectionStats({ words: 3, characters: 17 });

    renderStatusBar(<StatusBar />);
    expect(screen.getByText("3 words")).toBeInTheDocument();
    expect(screen.getByText("17 characters")).toBeInTheDocument();
    expect(screen.queryByText("1,250 words")).not.toBeInTheDocument();
  });

  it("hides stale stats synchronously and reveals the new counts after commit", () => {
    const frames: FrameRequestCallback[] = [];
    const raf = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((callback: FrameRequestCallback) => {
        frames.push(callback);
        return frames.length;
      });
    try {
      openNote("test.md");
      useEditorStatusStore.getState().setDocStats({ words: 10, characters: 20 });
      const { unmount } = renderStatusBar(<StatusBar />);
      const block = screen.getByTestId("status-word-count").parentElement;
      if (!block) throw new Error("stats block missing");
      expect(screen.getByText("10 words")).toBeInTheDocument();

      act(() => {
        openTabForTest({ path: "second.md", viewType: "markdown" });
      });
      expect(block.style.display).toBe("none");

      useEditorStatusStore.getState().setDocStats({ words: 3, characters: 7 });
      expect(screen.getByText("10 words")).toBeInTheDocument();

      act(() => {
        while (frames.length > 0) {
          const callback = frames.shift();
          callback?.(0);
        }
      });
      expect(block.style.display).toBe("");
      expect(screen.getByText("3 words")).toBeInTheDocument();
      expect(screen.getByText("7 characters")).toBeInTheDocument();
      unmount();
    } finally {
      raf.mockRestore();
    }
  });

  it("reads initial indexing state from the vault client snapshot", () => {
    openNote("test.md");
    const transport = createFakeTransport();
    const app = createApp({
      directTransport: transport,
      listen: transport.listen,
      focusTarget: null,
      visibilityTarget: null,
    });
    act(() => {
      app.events.emit("vault:indexing-progress", {
        total: 10,
        indexed: 3,
        percentage: 30,
        phase: "indexing",
      });
    });

    renderStatusBar(<StatusBar app={app} />);
    expect(screen.getByText("Indexing 3/10")).toBeInTheDocument();
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();
    app.dispose();
  });

  it("follows the hub indexing snapshot through progress, completion, and reset", () => {
    openNote("test.md");
    const transport = createFakeTransport();
    const app = createApp({
      directTransport: transport,
      listen: transport.listen,
      focusTarget: null,
      visibilityTarget: null,
    });

    renderStatusBar(<StatusBar app={app} />);
    expect(screen.getByText("Ready")).toBeInTheDocument();

    act(() => {
      app.events.emit("vault:indexing-progress", {
        total: 8,
        indexed: 5,
        percentage: 62,
        phase: "indexing",
      });
    });
    expect(screen.getByText("Indexing 5/8")).toBeInTheDocument();
    // The bar holds no private copy: it adds no listeners of its own.
    expect(app.events.listenerCount("vault:indexing-progress")).toBe(1);

    act(() => {
      app.events.emit("vault:indexing-complete", { total: 8, duration_ms: 10 });
    });
    expect(screen.getByText("Ready")).toBeInTheDocument();

    act(() => {
      app.events.emit("vault:indexing-progress", {
        total: 4,
        indexed: 1,
        percentage: 25,
        phase: "indexing",
      });
    });
    expect(screen.getByText("Indexing 1/4")).toBeInTheDocument();

    act(() => {
      app.events.emit("vault:reset", {
        ingressEpoch: 2,
        generation: null,
        reason: "test",
      });
    });
    expect(screen.getByText("Ready")).toBeInTheDocument();
    app.dispose();
  });

  it("renders dynamic plugin status items", () => {
    const transport = createFakeTransport();
    const app = createApp({
      directTransport: transport,
      listen: transport.listen,
      focusTarget: null,
      visibilityTarget: null,
    });
    app.plugins.setStatusBarItem({
      pluginId: "test-timer",
      text: "25:00",
      tooltip: "Pomodoro timer",
    });

    renderStatusBar(<StatusBar app={app} />);
    expect(screen.getByText("25:00")).toBeInTheDocument();
    app.dispose();
  });

  it("renders persistent zoom and editor font pills when non-default", () => {
    const prev = useSettingsStore.getState().values;
    useSettingsStore.setState({
      values: { ...prev, zoomLevel: 120, editorFontSize: 18 },
    });

    renderStatusBar(<StatusBar />);
    expect(screen.getByTestId("status-zoom-pill")).toHaveTextContent("120%");
    expect(screen.getByTestId("status-editor-font-pill")).toHaveTextContent("18px");

    act(() => {
      useSettingsStore.setState({
        values: { ...prev, zoomLevel: 100, editorFontSize: 16 },
      });
    });
    expect(screen.queryByTestId("status-zoom-pill")).not.toBeInTheDocument();
    expect(screen.queryByTestId("status-editor-font-pill")).not.toBeInTheDocument();
  });
});
