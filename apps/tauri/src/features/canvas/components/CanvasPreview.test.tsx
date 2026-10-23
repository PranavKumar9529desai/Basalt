import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CanvasPreview } from "./CanvasPreview";

// The preview must never reach for IPC: the shell already loaded the file text.
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const DOC = {
  nodes: [
    { id: "a", type: "text", x: 0, y: 0, width: 240, height: 120, text: "Signup" },
    { id: "b", type: "text", x: 420, y: 0, width: 240, height: 120, text: "Home" },
  ],
  edges: [{ id: "e1", fromNode: "a", toNode: "b" }],
};

describe("CanvasPreview", () => {
  afterEach(() => {
    cleanup();
    invoke.mockClear();
  });

  it("draws the document's own geometry from the raw file text", () => {
    const { container } = render(
      <CanvasPreview query="signup" rawContent={JSON.stringify(DOC)} />,
    );

    expect(screen.getByText(/2 cards · 1 connections/)).toBeTruthy();
    // The matched card is ringed, and its label is the only one legible here.
    expect(container.querySelectorAll("svg rect").length).toBe(3);
    expect(container.querySelector("svg text")?.textContent).toBe("Signup");
    // The preview never reaches for IPC: the shell already loaded the text.
    expect(invoke).not.toHaveBeenCalled();
  });

  it("reports unreadable documents instead of showing an empty board", () => {
    render(<CanvasPreview rawContent="{ not json" />);
    expect(screen.getByText("Failed to read canvas document.")).toBeTruthy();
  });
});
