import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { readingExtensions } from "../../src/editor";
import { renderModeFacet } from "../../src/preview/render-mode";
import type { RunQueryFn, RunTasksQueryFn } from "../../src/types";

function mountThumbnail(
  doc: string,
  extra: { runQuery?: RunQueryFn; runTasksQuery?: RunTasksQueryFn } = {},
) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [
        readingExtensions({
          runQuery: extra.runQuery,
          runTasksQuery: extra.runTasksQuery,
          thumbnail: true,
        }),
      ],
    }),
    parent,
  });
  return { view, parent };
}

describe("readingExtensions({ thumbnail: true })", () => {
  const views: EditorView[] = [];

  afterEach(() => {
    while (views.length) views.pop()!.destroy();
    document.body.replaceChildren();
  });

  it("stubs dql, tasks, and mermaid blocks as compact static placeholders without calling IPC runners", async () => {
    const runQuery = vi.fn<RunQueryFn>(async () => ({
      columns: [],
      rows: [],
      total: 0,
      has_more: false,
    }));
    const runTasksQuery = vi.fn<RunTasksQueryFn>(async () => ({
      columns: [],
      rows: [],
      total: 0,
      has_more: false,
    }));

    const doc = [
      "# Overview",
      "",
      "```dql",
      'TABLE file.name FROM "projects"',
      "```",
      "",
      "```tasks",
      "not done",
      "```",
      "",
      "```mermaid",
      "graph TD",
      "  A --> B",
      "```",
    ].join("\n");

    const { view } = mountThumbnail(doc, { runQuery, runTasksQuery });
    views.push(view);

    await Promise.resolve();

    expect(runQuery).not.toHaveBeenCalled();
    expect(runTasksQuery).not.toHaveBeenCalled();

    expect(view.dom.querySelector('[data-thumbnail-block="dql"]')).not.toBeNull();
    expect(view.dom.querySelector('[data-thumbnail-block="tasks"]')).not.toBeNull();
    expect(view.dom.querySelector('[data-thumbnail-block="mermaid"]')).not.toBeNull();

    expect(view.dom.querySelector(".cm-dql-error")).toBeNull();
    expect(view.dom.querySelector(".cm-task-error")).toBeNull();
    expect(view.dom.querySelector(".mermaid-guard-header")).toBeNull();
    expect(view.dom.querySelector(".cm-mermaid-loading")).toBeNull();
  });

  it("keeps note embeds out of the nested-editor path", () => {
    const { view } = mountThumbnail("![[Some note]]");
    views.push(view);
    // No host link/read capabilities in a thumbnail: the embed stays a plain
    // reading target instead of mounting another editor per card.
    expect(view.dom.querySelector(".cm-note-embed")).toBeNull();
    expect(view.dom.textContent).toContain("Some note");
  });

  it("configures read-only, non-editable reading mode and preserves standard markdown rendering", () => {
    const doc = [
      "# Title",
      "",
      "Paragraph with **bold** text.",
      "",
      "```ts",
      "const x = 1;",
      "```",
    ].join("\n");

    const { view } = mountThumbnail(doc);
    views.push(view);

    expect(view.state.readOnly).toBe(true);
    expect(view.state.facet(EditorView.editable)).toBe(false);
    expect(view.state.facet(renderModeFacet)).toBe("reading");
    expect(view.contentDOM.querySelector(".cm-live-heading-1")).not.toBeNull();
    expect(view.dom.querySelector(".cm-code-card")).not.toBeNull();
  });
});
