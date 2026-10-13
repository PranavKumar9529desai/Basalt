import { render } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { leafRegistry } from "@workspace/views";
import { getDocumentBadge, LeafIcon } from "./LeafIcon";

describe("LeafIcon", () => {
  beforeAll(() => {
    leafRegistry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md", ".markdown"],
      component: () => null,
    });
    leafRegistry.register({
      type: "canvas",
      name: "Canvas",
      extensions: [".canvas"],
      component: () => null,
    });
    leafRegistry.register({
      type: "drawing",
      name: "Drawing",
      extensions: [".excalidraw.md", ".excalidraw"],
      component: () => null,
    });
    leafRegistry.register({
      type: "kanban",
      name: "Kanban",
      extensions: [],
      component: () => null,
    });
  });

  it("renders a markdown document icon for markdown paths", () => {
    const { container } = render(<LeafIcon path="/vault/notes/daily.md" />);
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
  });

  it("resolves canvas icon for .canvas paths", () => {
    const { container } = render(<LeafIcon path="/vault/whiteboard.canvas" />);
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
    expect(leafRegistry.leafTypeForPath("/vault/whiteboard.canvas")).toBe(
      "canvas",
    );
  });

  it("resolves drawing icon for .excalidraw and .excalidraw.md paths", () => {
    expect(leafRegistry.leafTypeForPath("/vault/diagram.excalidraw")).toBe(
      "drawing",
    );
    expect(leafRegistry.leafTypeForPath("/vault/diagram.excalidraw.md")).toBe(
      "drawing",
    );
    const { container } = render(
      <LeafIcon path="/vault/diagram.excalidraw.md" />,
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
  });

  it("honors explicit leafKind over extension", () => {
    const { container } = render(
      <LeafIcon path="/vault/board.md" leafKind="kanban" />,
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
  });

  it("falls back to specialized extension when leafKind is default markdown", () => {
    const { container } = render(
      <LeafIcon path="/vault/diagram.excalidraw.md" leafKind="markdown" />,
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
  });

  it("resolves PDF and DOC badges for indexed non-markdown documents", () => {
    expect(getDocumentBadge("/vault/paper.pdf")).toBe("PDF");
    expect(getDocumentBadge("/vault/PAPER.PDF")).toBe("PDF");
    expect(getDocumentBadge("/vault/spec.docx")).toBe("DOC");
    expect(getDocumentBadge("/vault/deck.pptx")).toBe("DOC");
    expect(getDocumentBadge("/vault/sheet.xlsx")).toBe("DOC");
    expect(getDocumentBadge("/vault/notes.odt")).toBe("DOC");
    expect(getDocumentBadge("/vault/note.md")).toBeNull();
  });
});
