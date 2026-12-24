// @vitest-environment jsdom
import { createElement } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearDocumentPreviewCache, getViewServices, installViewServices, type DocumentKind, type PreviewVariant, type ViewServices } from "@workspace/views";
import { DocumentPreview } from "@workspace/views/react";
import { ViewRegistry } from "../shared/app/ViewRegistry";
import { registerBuiltinViews } from "./registrations";

/**
 * Kinds that must never fall back to raw markdown. Typed as a `Record` so
 * adding a `DocumentKind` fails to compile until it is covered.
 */
const RICH_PREVIEW_KINDS: Record<Exclude<DocumentKind, "markdown">, true> = {
  canvas: true,
  drawing: true,
  kanban: true,
  calendar: true,
};
const previewKinds = Object.keys(RICH_PREVIEW_KINDS) as Exclude<
  DocumentKind,
  "markdown"
>[];

const SAMPLE_DOCS: Record<
  Exclude<DocumentKind, "markdown">,
  { path: string; rawContent: string }
> = {
  canvas: {
    path: "boards/architecture.canvas",
    rawContent: JSON.stringify({
      nodes: [{ id: "n1", type: "text", x: 0, y: 0, width: 200, height: 100, text: "API" }],
      edges: [],
    }),
  },
  drawing: {
    path: "drawings/sketch.excalidraw.md",
    rawContent: "",
  },
  kanban: {
    path: "boards/sprint.md",
    rawContent: "---\nkanban-plugin: board\n---\n\n## Todo\n\n- [ ] Ship preview\n",
  },
  calendar: {
    path: "cal/schedule.md",
    rawContent:
      "---\ncalendar-plugin: calendar\n---\n\n```ics\nBEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR\n```\n",
  },
};

describe("document preview coverage", () => {
  const originalServices = getViewServices();

  afterEach(() => {
    if (originalServices) installViewServices(originalServices);
    clearDocumentPreviewCache();
  });

  it("every non-markdown document kind declares a rich preview and registered leaf", () => {
    const views = new ViewRegistry();
    registerBuiltinViews((view) => views.register(view));
    for (const kind of previewKinds) {
      expect(
        views.get(kind)?.preview,
        `${kind} has no preview — it would render the raw file as markdown`,
      ).toBeDefined();
      expect(views.get(kind), `${kind} leaf is not registered`).toBeDefined();
    }
  });

  it.each<PreviewVariant>(["full", "compact"])(
    "routes every DocumentKind through its adapter (never badge or raw markdown) in %s variant",
    async (variant) => {
      const readPreviewText = vi.fn(async (path: string) => {
        const hit = Object.values(SAMPLE_DOCS).find((d) => d.path === path);
        return hit?.rawContent ?? "# Hello";
      });
      const views = new ViewRegistry();
      registerBuiltinViews((view) => views.register(view));
      installViewServices({
        readPreviewText,
        resolveAsset: (p: string) => `asset://localhost/${p}`,
        views,
        // Rich previews parse through the endpoint tables, like the shell.
        endpoints: {
          queries: {
            parse_calendar_content: async () => ({
              ok: true,
              value: {
                frontmatter: null,
                shell_lines: [],
                prefix: "",
                suffix: "",
                events: [],
              },
            }),
            parse_kanban_content: async () => ({
              ok: true,
              value: {
                frontmatter: null,
                prelude: [],
                lanes: [],
                archive: null,
                settings: null,
                trailing_raw: [],
                trailing_newline: true,
              },
            }),
          },
        },
      } as unknown as ViewServices);

      for (const kind of previewKinds) {
        const sample = SAMPLE_DOCS[kind];
        const { container, unmount } = render(
          createElement(DocumentPreview, {
            path: sample.path,
            variant,
            leafKind: kind,
          }),
        );
        await waitFor(() => {
          const preview = container.querySelector(
            `[data-note-preview="${kind}"]`,
          );
          expect(preview).not.toBeNull();
          // The wrapper mounts before the lazy preview chunk resolves; unmounting
          // during suspension leaves the import in flight at environment teardown.
          expect(preview?.textContent ?? "").not.toContain("Loading…");
        });
        expect(container.querySelector("[data-asset-badge]")).toBeNull();
        unmount();
      }

      const { container: mdContainer, unmount: unmountMd } = render(
        createElement(DocumentPreview, {
          path: "notes/hello.md",
          variant,
          leafKind: "markdown",
          renderMarkdown: ({ doc }) =>
            createElement("div", { "data-rendered-markdown": "true" }, doc),
        }),
      );
      await waitFor(() => {
        expect(
          mdContainer.querySelector('[data-rendered-markdown="true"]'),
        ).not.toBeNull();
      });
      unmountMd();
    },
  );

  it("renders inline images and typed badges for non-document assets", () => {
    installViewServices({
      resolveAsset: (p: string) => `asset://localhost/${p}`,
    } as unknown as ViewServices);

    const { container: imgContainer, unmount: unmountImg } = render(
      createElement(DocumentPreview, {
        path: "assets/photo.png",
        variant: "compact",
      }),
    );
    expect(imgContainer.querySelector('[data-note-preview="image"] img')).not.toBeNull();
    unmountImg();

    render(
      createElement(DocumentPreview, {
        path: "views/tasks.base",
        variant: "compact",
      }),
    );
    expect(screen.getByText("BASE")).toBeTruthy();
  });
});
