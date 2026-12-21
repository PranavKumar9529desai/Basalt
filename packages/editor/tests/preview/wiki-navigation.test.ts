import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { codeFolding, foldEffect, foldedRanges } from "@codemirror/language";
import { createEditorState } from "../_helpers/parse-markdown";
import {
  cancelSubpathReveal,
  revealSubpathInView,
  subpathFlashField,
  subpathFlashTheme,
  subpathResolverFacet,
} from "../../src/preview/subpath";
import { navigateWikiTarget } from "../../src/preview/wiki-navigation";
import type { SubpathResolution, SubpathResolver } from "../../src/types";

const DOC = "# Alpha\n## Beta\nbody\n# Gamma\n";

const beta = (): SubpathResolution => ({
  kind: "heading",
  from: DOC.indexOf("## Beta"),
  to: DOC.indexOf("# Gamma"),
  label: "Beta",
  dedent: 0,
  marker: null,
  text: "",
});

function makeView(resolve: SubpathResolver): EditorView {
  const state = createEditorState(DOC, {
    extensions: [
      codeFolding(),
      subpathResolverFacet.of(resolve),
      subpathFlashField,
      subpathFlashTheme,
    ],
  });
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  return new EditorView({ state, parent });
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("same-note subpath navigation", () => {
  it("unfolds a folded target, selects its start and flashes the range", () => {
    const view = makeView((_text, subpath) =>
      subpath === "#beta" ? beta() : null,
    );
    view.dispatch({
      effects: foldEffect.of({
        from: view.state.doc.line(2).from,
        to: view.state.doc.line(3).from,
      }),
    });
    expect(foldedRanges(view.state).size).toBe(1);

    navigateWikiTarget(view, { path: "", subpath: "#beta" }, "current");

    expect(view.state.selection.main.head).toBe(beta().from);
    expect(foldedRanges(view.state).size).toBe(0);
    expect(view.state.field(subpathFlashField).size).toBe(1);
    view.destroy();
  });

  it("clears the flash after the timeout", () => {
    vi.useFakeTimers();
    const view = makeView(() => beta());
    navigateWikiTarget(view, { path: "", subpath: "#beta" }, "current");
    expect(view.state.field(subpathFlashField).size).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(view.state.field(subpathFlashField).size).toBe(0);
    view.destroy();
  });

  it("retries while the resolver is not ready, then reveals", () => {
    vi.useFakeTimers();
    let calls = 0;
    const view = makeView((_text, subpath) =>
      subpath === "#beta" && ++calls >= 3 ? beta() : null,
    );
    revealSubpathInView(view, "#beta");
    expect(view.state.selection.main.head).toBe(0);
    vi.advanceTimersByTime(200);
    expect(view.state.selection.main.head).toBe(beta().from);
    view.destroy();
  });

  it("does not dispatch into a document switched mid-retry", () => {
    vi.useFakeTimers();
    const view = makeView(() => null);
    revealSubpathInView(view, "#missing");
    view.setState(
      EditorState.create({
        doc: "# Switched\n\nother body\n",
        selection: { anchor: 5 },
      }),
    );
    vi.advanceTimersByTime(1000);
    // The retry chain belonged to the old document; the new tab keeps its
    // own caret instead of being jumped to the top.
    expect(view.state.selection.main.head).toBe(5);
    view.destroy();
  });

  it("cancels retries explicitly and after destroy", () => {
    vi.useFakeTimers();
    const view = makeView(() => null);
    view.dispatch({ selection: { anchor: 7 } });
    revealSubpathInView(view, "#missing");
    cancelSubpathReveal(view);
    vi.advanceTimersByTime(1000);
    expect(view.state.selection.main.head).toBe(7);

    revealSubpathInView(view, "#missing");
    view.destroy();
    expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
  });

  it("lands at the top when the subpath never resolves", () => {
    vi.useFakeTimers();
    const view = makeView(() => null);
    view.dispatch({ selection: { anchor: 5 } });
    revealSubpathInView(view, "#missing");
    vi.advanceTimersByTime(1000);
    expect(view.state.selection.main.head).toBe(0);
    view.destroy();
  });
});
