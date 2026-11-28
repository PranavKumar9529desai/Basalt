import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CanvasPreview } from "./CanvasPreview";
const { mockQueries } = vi.hoisted(() => ({
  mockQueries: () => {
    const hostCall = vi.fn<
      (endpoint: string, args?: unknown) => Promise<unknown>
    >(async () => []);
    return new Proxy(
      {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
      {
        get(_target, endpoint: string) {
          return (...args: unknown[]) =>
            hostCall(endpoint, ...args).then((value) => ({ ok: true, value }));
        },
      },
    );
  },
}));

// The preview must never reach for IPC: the shell already loaded the file text.
vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

const DOC = {
  nodes: [
    {
      id: "a",
      type: "text",
      x: 0,
      y: 0,
      width: 240,
      height: 120,
      text: "Signup",
    },
    {
      id: "b",
      type: "text",
      x: 420,
      y: 0,
      width: 240,
      height: 120,
      text: "Home",
    },
  ],
  edges: [{ id: "e1", fromNode: "a", toNode: "b" }],
};

describe("CanvasPreview", () => {
  afterEach(() => {
    cleanup();
  });

  it("draws the document's own geometry from the raw file text", () => {
    const { container } = render(
      <CanvasPreview query="signup" rawContent={JSON.stringify(DOC)} />,
    );

    // The matched card is ringed, and its label is the only one legible here.
    expect(container.querySelectorAll("svg rect").length).toBe(3);
    expect(container.querySelector("svg text")?.textContent).toBe("Signup");
  });

  it("rings no card when the hit matches nothing on the board", () => {
    const { container } = render(
      <CanvasPreview
        matchText="no such line"
        rawContent={JSON.stringify(DOC)}
      />,
    );

    // Two cards, no focus ring, and no card claimed as the match.
    expect(container.querySelectorAll("svg rect").length).toBe(2);
  });

  it("reports unreadable documents instead of showing an empty board", () => {
    render(<CanvasPreview rawContent="{ not json" />);
    expect(screen.getByText("Failed to read canvas document.")).toBeTruthy();
  });
});
