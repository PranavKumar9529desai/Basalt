import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBar } from "./StatusBar";
import { usePluginsStore } from "../features/plugins";
import { useActiveNoteStore } from "../features/editor";

describe("<StatusBar />", () => {
  it("renders without infinite loop and shows default ready state", () => {
    render(<StatusBar />);
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("renders live word count and character count for active note", () => {
    useActiveNoteStore
      .getState()
      .setActiveNote({ path: "/vault/test.md", name: "test.md" });
    useActiveNoteStore
      .getState()
      .setDocStats({ words: 1250, characters: 8400 });

    render(<StatusBar />);
    expect(screen.getByText("1,250 words")).toBeInTheDocument();
    expect(screen.getByText("8,400 characters")).toBeInTheDocument();
  });

  it("shows document totals when the selection is empty", () => {
    useActiveNoteStore
      .getState()
      .setActiveNote({ path: "/vault/test.md", name: "test.md" });
    useActiveNoteStore.getState().setDocStats({ words: 1250, characters: 8400 });
    useActiveNoteStore.getState().setSelectionStats(null);

    render(<StatusBar />);
    expect(screen.getByText("1,250 words")).toBeInTheDocument();
    expect(screen.getByText("8,400 characters")).toBeInTheDocument();
  });

  it("shows selection counts when the selection is non-empty", () => {
    useActiveNoteStore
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
