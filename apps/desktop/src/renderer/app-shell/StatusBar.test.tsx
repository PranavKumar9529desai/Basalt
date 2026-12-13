import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StatusBar } from "./StatusBar";
import { usePluginsStore } from "../features/plugins";
import { useEditorStatusStore } from "../features/editor";
import {
  clearAppRuntime,
  setAppRuntime,
} from "../shared/actions/appRuntimeRef";
import {
  getTestWorkspace,
  openTabForTest,
  resetTestWorkspace,
} from "../shared/commands/testUtils";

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
    usePluginsStore.setState({ statusBarItems: {} });
  });

  it("renders without infinite loop and shows default ready state", () => {
    render(<StatusBar />);
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("renders live word count and character count for active note", () => {
    openNote("test.md");
    useEditorStatusStore
      .getState()
      .setDocStats({ words: 1250, characters: 8400 });

    render(<StatusBar />);
    expect(screen.getByText("1,250 words")).toBeInTheDocument();
    expect(screen.getByText("8,400 characters")).toBeInTheDocument();
  });

  it("shows document totals when the selection is empty", () => {
    openNote("test.md");
    useEditorStatusStore
      .getState()
      .setDocStats({ words: 1250, characters: 8400 });
    useEditorStatusStore.getState().setSelectionStats(null);

    render(<StatusBar />);
    expect(screen.getByText("1,250 words")).toBeInTheDocument();
    expect(screen.getByText("8,400 characters")).toBeInTheDocument();
  });

  it("shows selection counts when the selection is non-empty", () => {
    openNote("test.md");
    useEditorStatusStore
      .getState()
      .setSelectionStats({ words: 3, characters: 17 });

    render(<StatusBar />);
    expect(screen.getByText("3 words")).toBeInTheDocument();
    expect(screen.getByText("17 characters")).toBeInTheDocument();
    expect(screen.queryByText("1,250 words")).not.toBeInTheDocument();
  });

  it("reads initial indexing state from the vault client", () => {
    openNote("test.md");
    setAppRuntime({
      app: {
        vault: {
          isIndexing: true,
          indexingProgress: {
            total: 10,
            indexed: 3,
            percentage: 30,
            phase: "indexing",
          },
        },
        events: { on: () => () => {} },
      },
      workspace: getTestWorkspace(),
      vaultPath: "/vault",
      flush: async () => "clean",
      dispose: () => {},
    } as never);

    render(<StatusBar />);
    expect(screen.getByText("Indexing 3/10")).toBeInTheDocument();
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();
  });

  it("follows indexing progress, completion, and reset events", () => {
    openNote("test.md");
    const handlers = new Map<string, Set<(payload: never) => void>>();
    const events = {
      on: (topic: string, listener: (payload: never) => void) => {
        let set = handlers.get(topic);
        if (!set) {
          set = new Set();
          handlers.set(topic, set);
        }
        set.add(listener);
        return () => {
          set.delete(listener);
        };
      },
      emit: (topic: string, payload: unknown) => {
        for (const handler of handlers.get(topic) ?? []) {
          handler(payload as never);
        }
      },
    };
    setAppRuntime({
      app: {
        vault: { isIndexing: false, indexingProgress: null },
        events,
      },
      workspace: getTestWorkspace(),
      vaultPath: "/vault",
      flush: async () => "clean",
      dispose: () => {},
    } as never);

    render(<StatusBar />);
    expect(screen.getByText("Ready")).toBeInTheDocument();

    act(() => {
      events.emit("vault:indexing-progress", {
        total: 8,
        indexed: 5,
        percentage: 62,
        phase: "indexing",
      });
    });
    expect(screen.getByText("Indexing 5/8")).toBeInTheDocument();

    act(() => {
      events.emit("vault:indexing-complete", { total: 8, duration_ms: 10 });
    });
    expect(screen.getByText("Ready")).toBeInTheDocument();

    act(() => {
      events.emit("vault:indexing-progress", {
        total: 4,
        indexed: 1,
        percentage: 25,
        phase: "indexing",
      });
    });
    expect(screen.getByText("Indexing 1/4")).toBeInTheDocument();

    act(() => {
      events.emit("vault:reset", {
        epoch: 2,
        generation: null,
        reason: "test",
      });
    });
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("renders dynamic plugin status items", () => {
    usePluginsStore.getState().setStatusBarItem({
      pluginId: "test-timer",
      text: "25:00",
      tooltip: "Pomodoro timer",
    });

    render(<StatusBar />);
    expect(screen.getByText("25:00")).toBeInTheDocument();
  });
});
