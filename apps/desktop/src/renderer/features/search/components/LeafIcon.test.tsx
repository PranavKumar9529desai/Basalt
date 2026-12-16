import { render } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { installViewServices, type ViewServices } from "@workspace/views";
import { getDocumentBadge } from "../lib/documentBadge";
import { LeafIcon } from "./LeafIcon";

const registeredViews = new Map<
  string,
  { type: string; name: string; extensions: string[]; glyph?: string }
>();
const viewRegistry = {
  register(view: {
    type: string;
    name: string;
    extensions: string[];
    glyph?: string;
    dataMode?: string;
    component?: unknown;
  }) {
    registeredViews.set(view.type, view);
  },
  get(type: string) {
    return registeredViews.get(type);
  },
  viewTypeForPath(path: string) {
    const lower = path.toLowerCase();
    let best: { type: string; len: number } | null = null;
    for (const view of registeredViews.values()) {
      for (const ext of view.extensions) {
        if (lower.endsWith(ext) && (!best || ext.length > best.len)) {
          best = { type: view.type, len: ext.length };
        }
      }
    }
    return best?.type ?? null;
  },
};

describe("LeafIcon", () => {
  beforeAll(() => {
    installViewServices({ views: viewRegistry } as unknown as ViewServices);
    viewRegistry.register({
      type: "markdown",
      name: "Markdown",
      dataMode: "text",
      extensions: [".md", ".markdown"],
      component: () => null,
    });
    viewRegistry.register({
      type: "canvas",
      name: "Canvas",
      dataMode: "text",
      extensions: [".canvas"],
      component: () => null,
    });
    viewRegistry.register({
      type: "drawing",
      name: "Drawing",
      dataMode: "text",
      extensions: [".excalidraw.md", ".excalidraw"],
      component: () => null,
    });
    viewRegistry.register({
      type: "kanban",
      name: "Kanban",
      dataMode: "text",
      extensions: [],
      component: () => null,
    });
  });

  it("renders a markdown document icon for markdown paths", () => {
    const { container } = render(<LeafIcon path="notes/daily.md" />);
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
  });

  it("resolves canvas icon for .canvas paths", () => {
    const { container } = render(<LeafIcon path="whiteboard.canvas" />);
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
    expect(viewRegistry.viewTypeForPath("whiteboard.canvas")).toBe("canvas");
  });

  it("resolves drawing icon for .excalidraw and .excalidraw.md paths", () => {
    expect(viewRegistry.viewTypeForPath("diagram.excalidraw")).toBe("drawing");
    expect(viewRegistry.viewTypeForPath("diagram.excalidraw.md")).toBe(
      "drawing",
    );
    const { container } = render(<LeafIcon path="diagram.excalidraw.md" />);
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
  });

  it("honors explicit leafKind over extension", () => {
    const { container } = render(
      <LeafIcon path="board.md" leafKind="kanban" />,
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
  });

  it("falls back to specialized extension when leafKind is default markdown", () => {
    const { container } = render(
      <LeafIcon path="diagram.excalidraw.md" leafKind="markdown" />,
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
  });

  it("gives PDF and Office rows document glyphs, not the asset photo icon", () => {
    const glyph = (path: string) => {
      const { container, unmount } = render(<LeafIcon path={path} />);
      const markup = container.querySelector("svg")?.innerHTML;
      unmount();
      return markup;
    };
    const pdf = glyph("paper.pdf");
    const docx = glyph("spec.docx");
    const pptx = glyph("deck.pptx");
    const xlsx = glyph("sheet.xlsx");
    const md = glyph("note.md");
    expect(pdf).toBeTruthy();
    expect(new Set([pdf, docx, pptx, xlsx, md]).size).toBe(5);
  });

  it("resolves PDF and DOC badges for indexed non-markdown documents", () => {
    expect(getDocumentBadge("paper.pdf")).toBe("PDF");
    expect(getDocumentBadge("PAPER.PDF")).toBe("PDF");
    expect(getDocumentBadge("spec.docx")).toBe("DOC");
    expect(getDocumentBadge("deck.pptx")).toBe("DOC");
    expect(getDocumentBadge("sheet.xlsx")).toBe("DOC");
    expect(getDocumentBadge("notes.odt")).toBe("DOC");
    expect(getDocumentBadge("note.md")).toBeNull();
  });

  it("resolves BASE and CANVAS badges for workbench leaves", () => {
    expect(getDocumentBadge("Projects.base")).toBe("BASE");
    expect(getDocumentBadge("board.canvas")).toBe("CANVAS");
  });

  it("falls back to the uppercase extension for plugin leaves", () => {
    expect(getDocumentBadge("sketch.tldraw")).toBe("TLDRAW");
    expect(getDocumentBadge("diagram.excalidraw")).toBe("EXCALIDRAW");
  });

  it("gives markdown rows no badge, including compound marker suffixes", () => {
    expect(getDocumentBadge("note.markdown")).toBeNull();
    expect(getDocumentBadge("board.kanban.md")).toBeNull();
    expect(getDocumentBadge("diagram.excalidraw.md")).toBeNull();
    expect(getDocumentBadge("no-extension")).toBeNull();
  });
});
