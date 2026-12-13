import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { StatusBar } from "./StatusBar";
import { usePluginsStore } from "../features/plugins";
import { useEditorStatusStore } from "../features/editor";
import {
  openTabForTest,
  resetTestWorkspace,
} from "../shared/commands/testUtils";

function openNote(path: string) {
  resetTestWorkspace();
  openTabForTest({ path, viewType: "markdown" });
}

describe("<StatusBar />", () => {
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
