/**
 * Tier 2 — live preview for `![alt](url)` images.
 *
 * Remote images must never load in place (production `img-src` has no
 * `https:`): they render as a chip whose one action materializes the bytes
 * through the injected `materializeRemoteImage` seam, then rewrites the
 * Markdown to a vault embed. Vault/data images keep the real media widget.
 */
import { describe, expect, it, vi } from "vitest";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, type WidgetType } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { handleMarkdownImageNode } from "../../src/preview/embeds";
import { materializeRemoteImageFacet } from "../../src/facets";
import { makeContext, makeCollector } from "../_helpers";

const REMOTE_DOC = "before ![shot](https://cdn.example.com/shot.png) after";

function imageNode(state: EditorState): SyntaxNode {
  const tree =
    ensureSyntaxTree(state, state.doc.length, 10_000) ?? syntaxTree(state);
  const found: SyntaxNode[] = [];
  tree.iterate({
    enter(n) {
      if (n.name === "Image") found.push(n.node);
    },
  });
  return found[0]!;
}

describe("remote markdown images", () => {
  it("renders a save chip instead of an image element", () => {
    const { ctx, state } = makeContext(REMOTE_DOC, {
      extensions: [
        materializeRemoteImageFacet.of(async () => ({
          error: "fetch-failed" as const,
        })),
      ],
    });
    const collector = makeCollector();

    expect(
      handleMarkdownImageNode(imageNode(state), ctx, collector),
    ).toBe(true);
    expect(collector.replaces).toHaveLength(1);
    const widget = collector.replaces[0]?.widget as WidgetType & {
      constructor: { name: string };
    };
    expect(widget.constructor.name).toBe("RemoteImageChipWidget");
  });

  it("keeps real media for a data URL", () => {
    const doc = "before ![x](data:image/png;base64,AAAA) after";
    const { ctx, state } = makeContext(doc);
    const collector = makeCollector();

    expect(handleMarkdownImageNode(imageNode(state), ctx, collector)).toBe(
      true,
    );
    expect(collector.replaces).toHaveLength(1);
    const widget = collector.replaces[0]?.widget as WidgetType & {
      constructor: { name: string };
    };
    expect(widget.constructor.name).not.toBe("RemoteImageChipWidget");
  });

  it("materializes on click and rewrites the embed", async () => {
    const save = vi.fn(async () => ({ path: "attachments/shot.png" }));
    const { ctx, state } = makeContext(REMOTE_DOC, {
      extensions: [materializeRemoteImageFacet.of(save)],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    const collector = makeCollector();
    handleMarkdownImageNode(imageNode(view.state), ctx, collector);
    const widget = collector.replaces[0]!.widget as WidgetType;
    const chip = widget.toDOM(view) as HTMLElement;
    parent.appendChild(chip);

    expect(chip.querySelector("img")).toBeNull();
    chip.click();

    await vi.waitFor(() => {
      expect(view.state.doc.toString()).toBe(
        "before ![[attachments/shot.png|shot]] after",
      );
    });
    expect(save).toHaveBeenCalledWith(
      "https://cdn.example.com/shot.png",
      "shot",
    );
    view.destroy();
    parent.remove();
  });

  it("keeps the declared size when it rewrites the embed", async () => {
    const save = vi.fn(async () => ({ path: "attachments/shot.png" }));
    const doc = "![shot|320x200](https://cdn.example.com/shot.png)";
    const { ctx, state } = makeContext(doc, {
      extensions: [materializeRemoteImageFacet.of(save)],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    const collector = makeCollector();
    handleMarkdownImageNode(imageNode(view.state), ctx, collector);
    const widget = collector.replaces[0]!.widget as WidgetType;
    const chip = widget.toDOM(view) as HTMLElement;
    parent.appendChild(chip);
    chip.click();

    await vi.waitFor(() => {
      expect(view.state.doc.toString()).toBe(
        "![[attachments/shot.png|shot|320x200]]",
      );
    });
    view.destroy();
    parent.remove();
  });

  it("drops a size-only suffix from the caption", async () => {
    const save = vi.fn(async () => ({ path: "attachments/shot.png" }));
    const doc = "![320x200](https://cdn.example.com/shot.png)";
    const { ctx, state } = makeContext(doc, {
      extensions: [materializeRemoteImageFacet.of(save)],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    const collector = makeCollector();
    handleMarkdownImageNode(imageNode(view.state), ctx, collector);
    const chip = (collector.replaces[0]!.widget as WidgetType).toDOM(
      view,
    ) as HTMLElement;
    parent.appendChild(chip);
    chip.click();

    await vi.waitFor(() => {
      expect(view.state.doc.toString()).toBe(
        "![[attachments/shot.png|320x200]]",
      );
    });
    view.destroy();
    parent.remove();
  });

  it("resets the chip when the note changed during the fetch", async () => {
    let release: ((value: { path: string }) => void) | undefined;
    const save = vi.fn(
      () =>
        new Promise<{ path: string }>((resolve) => {
          release = resolve;
        }),
    );
    const { ctx, state } = makeContext(REMOTE_DOC, {
      extensions: [materializeRemoteImageFacet.of(save)],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    const collector = makeCollector();
    handleMarkdownImageNode(imageNode(view.state), ctx, collector);
    const chip = (collector.replaces[0]!.widget as WidgetType).toDOM(
      view,
    ) as HTMLElement;
    parent.appendChild(chip);
    chip.click();

    // Typing above the image shifts its range while the fetch is in flight.
    view.dispatch({ changes: { from: 0, insert: "typed " } });
    release?.({ path: "attachments/shot.png" });

    await vi.waitFor(() => {
      expect(chip.textContent).toContain("Try again");
    });
    expect(view.state.doc.toString()).toBe(`typed ${REMOTE_DOC}`);
    view.destroy();
    parent.remove();
  });

  it("reports a transient failure differently from a refused host", async () => {
    const save = vi.fn(async () => ({ error: "fetch-failed" as const }));
    const { ctx, state } = makeContext(REMOTE_DOC, {
      extensions: [materializeRemoteImageFacet.of(save)],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    const collector = makeCollector();
    handleMarkdownImageNode(imageNode(view.state), ctx, collector);
    const chip = (collector.replaces[0]!.widget as WidgetType).toDOM(
      view,
    ) as HTMLElement;
    parent.appendChild(chip);
    chip.click();

    await vi.waitFor(() => {
      expect(chip.textContent).toContain("Save failed");
    });
    expect(view.state.doc.toString()).toBe(REMOTE_DOC);
    view.destroy();
    parent.remove();
  });

  it("reports a host the host refuses without rewriting", async () => {
    const save = vi.fn(async () => ({ error: "host-not-allowed" as const }));
    const { ctx, state } = makeContext(REMOTE_DOC, {
      extensions: [materializeRemoteImageFacet.of(save)],
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    const collector = makeCollector();
    handleMarkdownImageNode(imageNode(view.state), ctx, collector);
    const widget = collector.replaces[0]!.widget as WidgetType;
    const chip = widget.toDOM(view) as HTMLElement;
    parent.appendChild(chip);
    chip.click();

    await vi.waitFor(() => {
      expect(chip.textContent).toContain("Host not allowed");
    });
    expect(view.state.doc.toString()).toBe(REMOTE_DOC);
    view.destroy();
    parent.remove();
  });
});
