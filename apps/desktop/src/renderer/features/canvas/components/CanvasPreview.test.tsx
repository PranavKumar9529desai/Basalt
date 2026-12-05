import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearDocumentPreviewCache,
  installViewServices,
  type ViewServices,
} from "@workspace/views";
import { CanvasPreview } from "./CanvasPreview";

function makeTestViewServices(
  overrides: Partial<ViewServices>,
): ViewServices {
  return {
    openNote: async () => null,
    markTabDirty: () => {},
    findLinkTarget: () => undefined,
    revealFolder: () => {},
    getOpenTabIds: () => new Set(),
    getOpenTabPaths: () => new Set(),
    getTabInfo: () => null,
    onTabStructureChanged: () => () => {},
    persistGraphState: () => {},
    getGraphState: () => null,
    vaultPath: "/vault",
    renameNote: async () => ({
      ok: false,
      error: "unused",
    }),
    ...overrides,
  };
}

const DOC = {
  nodes: [
    {
      id: "grp",
      type: "group",
      x: -20,
      y: -20,
      width: 720,
      height: 180,
      label: "Flow",
      color: "5",
    },
    {
      id: "a",
      type: "text",
      x: 0,
      y: 0,
      width: 240,
      height: 120,
      text: "## Signup\n- [x] Verify email",
    },
    {
      id: "b",
      type: "link",
      x: 420,
      y: 0,
      width: 240,
      height: 120,
      url: "https://basalt.dev/home",
    },
  ],
  edges: [{ id: "e1", fromNode: "a", toNode: "b", label: "next" }],
};

describe("CanvasPreview", () => {
  afterEach(() => {
    cleanup();
    clearDocumentPreviewCache();
  });

  it("renders rich node cards, group labels, edge labels, and focus callout in full mode", () => {
    const { container } = render(
      <CanvasPreview query="signup" rawContent={JSON.stringify(DOC)} />,
    );

    expect(container.querySelector('[data-canvas-preview-stage="full"]')).toBeTruthy();
    expect(container.querySelector('[data-canvas-focused="true"]')).toBeTruthy();
    expect(container.textContent).toContain("Flow");
    expect(container.textContent).toContain("Verify email");
    expect(container.textContent).toContain("basalt.dev");
    expect(container.textContent).toContain("next");
  });

  it("uses transparent backdrop in compact mode and renders without focus ring", () => {
    const { container } = render(
      <CanvasPreview
        variant="compact"
        matchText="signup"
        rawContent={JSON.stringify(DOC)}
      />,
    );

    const stage = container.querySelector('[data-canvas-preview-stage="compact"]');
    expect(stage?.className).toContain("bg-transparent");
    expect(container.querySelector('[data-canvas-focused="true"]')).toBeNull();
  });

  it("rings no card when the hit matches nothing on the board", () => {
    const { container } = render(
      <CanvasPreview
        matchText="no such line"
        rawContent={JSON.stringify(DOC)}
      />,
    );

    expect(container.querySelector('[data-canvas-focused="true"]')).toBeNull();
  });

  it("reports unreadable documents instead of showing an empty board", () => {
    render(<CanvasPreview rawContent="{ not json" />);
    expect(screen.getByText("Failed to read canvas document.")).toBeTruthy();
  });

  it("loads and renders linked markdown file node text", async () => {
    installViewServices(
      makeTestViewServices({
        readPreviewText: async () =>
          "---\ntags: [arch]\n---\n## Linked Heading\nLinked note body",
      }),
    );
    const docWithNote = {
      nodes: [
        {
          id: "n1",
          type: "file",
          x: 0,
          y: 0,
          width: 320,
          height: 240,
          file: "z-architecture.md",
        },
      ],
    };
    render(<CanvasPreview rawContent={JSON.stringify(docWithNote)} />);
    expect(await screen.findByText("Linked Heading")).toBeTruthy();
    expect(screen.getByText("Linked note body")).toBeTruthy();
  });
});
