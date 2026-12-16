import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { AmbiguousPasteRequest } from "@workspace/editor/paste-extension";
import type { EditorController } from "../lib/controller";
import {
  EditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "../lib/registry";
import * as store from "../lib/pasteAsPicker";
import { PasteAsPicker } from "./PasteAsPicker";

const request: AmbiguousPasteRequest = {
  options: [
    { id: "keep-formatting", label: "Keep formatting" },
    { id: "plain-text", label: "Plain text" },
  ],
  defaultId: "keep-formatting",
  anchor: { x: 40, y: 60 },
};

/** The store is a module singleton: reset it and mount in one step, so the
 *  component's first render already sees the state under test. */
function mountWith(
  setup: { sourceUrl?: string | null; failedMedia?: number; lane?: string } = {},
  showProvenance = true,
) {
  const token = store.beginPaste(setup.sourceUrl ?? null);
  store.recordPasteOutcome(token, {
    lane: (setup.lane ?? "markdown") as store.PasteLane,
    failedMedia: setup.failedMedia ?? 0,
  });
  const resolve = vi.fn();
  store.showPasteAsPicker(request, resolve);
  const view = render(<PasteAsPicker showProvenance={showProvenance} />);
  return { resolve, view };
}

describe("PasteAsPicker", () => {
  beforeEach(() => {
    store.dismissPasteAsPicker();
  });

  it("renders the provenance line as plain text", () => {
    mountWith({ sourceUrl: "https://claude.ai/chat/abc" });
    expect(screen.getByRole("note").textContent).toBe("Pasted from Claude");
  });

  it("does not render HTML from the source URL", () => {
    mountWith({ sourceUrl: "https://example.com/<img src=x>" });
    const line = screen.getByRole("note");
    expect(line.textContent).toBe("Pasted from a web page");
    expect(line.querySelector("img")).toBeNull();
  });

  it("hides the provenance line when the setting is off", () => {
    mountWith({ sourceUrl: "https://claude.ai/x" }, false);
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("labels the options with the lane the paste took", () => {
    mountWith();
    expect(screen.getByText("Markdown (cleaned)")).toBeDefined();
    expect(screen.getByText("Plain text")).toBeDefined();
  });

  it("collapses N media failures into one dismissible line", () => {
    mountWith({ sourceUrl: "https://chatgpt.com/c/1", failedMedia: 3 });
    const status = screen.getByRole("status");
    expect(status.textContent).toContain(
      "3 images could not be saved — they may expire",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss paste warning" }),
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows a warning at the paste point when there is no chooser", () => {
    // Warnings have no request to anchor to: they follow the caret.
    const view = {
      coordsAtPos: () => ({ left: 12, top: 30, right: 12, bottom: 30 }),
      state: { selection: { main: { head: 0 } } },
    } as unknown as ReturnType<EditorController["getView"]>;
    const editorControllerRegistry = new EditorControllerRegistry();
    setEditorControllerRegistryForTest(editorControllerRegistry);
    const registration = editorControllerRegistry.register("test-pane", {
      getView: () => view,
    } as unknown as EditorController);

    try {
      const token = store.beginPaste("https://gemini.google.com/app");
      store.recordPasteOutcome(token, { lane: "markdown", failedMedia: 2 });
      render(<PasteAsPicker />);

      expect(screen.getByRole("status").textContent).toContain(
        "2 images could not be saved",
      );
    } finally {
      registration.dispose();
      setEditorControllerRegistryForTest(null);
    }
  });

  it("dismissing with Escape keeps the default and resolves null", () => {
    const { resolve } = mountWith({ sourceUrl: "https://claude.ai/x" });
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    expect(resolve).toHaveBeenCalledWith(null);
    expect(store.getPendingPasteAs()).toBeNull();
  });
});
