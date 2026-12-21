// @vitest-environment jsdom
// Integration seam: the preview deps built by the shell resolve relative
// media, links and note embeds against the note the preview renders, with no
// hand-built PreviewDeps in the test.
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { readingExtensions } from "@workspace/editor";
import type { ViewServices } from "@workspace/views";
import { describe, expect, it, vi } from "vitest";
import { createPreviewDeps } from "../shared/hooks/usePreviewDeps";

function services() {
  const resolved: Array<[string, string | undefined]> = [];
  const opened: string[] = [];
  const viewServices = {
    endpoints: {},
    resolveAsset: (target: string, sourcePath?: string) =>
      `asset:///vault/${sourcePath ?? ""}/${target}`,
    findLinkTarget: (target: string, sourcePath?: string) => {
      resolved.push([target, sourcePath]);
      if (target === "Embedded") return { path: "notes/Embedded.md", type: "note" };
      if (target === "Child" && sourcePath === "notes/Host.md") {
        return { path: "notes/Child.md", type: "note" };
      }
      return undefined;
    },
    readPreviewText: async () => "# Embedded\n\nEmbedded body.",
    openNote: async (path: string) => {
      opened.push(path);
      return null;
    },
    revealFolder: () => {},
  } as unknown as ViewServices;
  return { viewServices, resolved, opened };
}

describe("preview deps source paths", () => {
  it("scopes relative media and note embeds to the previewed note", async () => {
    const { viewServices } = services();
    const { deps } = createPreviewDeps(viewServices);
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({
        doc: "![[./pic.png]]\n\n![[Embedded]]",
        extensions: [
          readingExtensions({
            ...deps,
            sourcePath: () => "notes/Host.md",
            onOpenLink: (link, _options) =>
              deps.onOpenLink(link, "notes/Host.md"),
          }),
        ],
      }),
      parent,
    });
    try {
      // The media widget resolved the relative target through the surface's
      // own source path, and the resulting URL reaches the rendered image.
      const img = view.dom.querySelector("img");
      expect(img?.src).toContain("notes/Host.md");
      expect(img?.src).toContain("pic.png");
      await vi.waitFor(() => {
        expect(
          view.dom.querySelector(".cm-note-embed-body")?.textContent,
        ).toContain("Embedded body.");
      });
    } finally {
      view.destroy();
      parent.remove();
    }
  });

  it("opens a preview link through the previewed note, not the active tab", () => {
    const { viewServices, resolved, opened } = services();
    const { deps } = createPreviewDeps(viewServices);

    deps.onOpenLink("Child", "notes/Host.md");
    expect(resolved).toContainEqual(["Child", "notes/Host.md"]);
    expect(opened).toEqual(["notes/Child.md"]);
  });
});
