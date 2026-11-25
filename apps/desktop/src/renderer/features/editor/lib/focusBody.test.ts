import { beforeEach, describe, expect, it, vi } from "vitest";
import { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { focusBodyAt } from "./focusBody";

function viewFor(doc: Text, mode: "live" | "reading" | "source" = "live") {
  const dispatch = vi.fn();
  const focus = vi.fn();
  return {
    view: {
      state: { doc, facet: () => mode },
      dispatch,
      focus,
    } as unknown as EditorView,
    dispatch,
    focus,
  };
}

const doc = () => Text.of(["---", "title: x", "---", "", "# Heading"]);

describe("focusBodyAt", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
  });

  it("clamps an anchor inside the hidden frontmatter to the body start", () => {
    const text = doc();
    const { view, dispatch } = viewFor(text);
    focusBodyAt(view, 0);

    expect(dispatch).toHaveBeenCalledWith({
      selection: { anchor: text.line(5).from },
    });
  });

  it("keeps an anchor that is already in the body", () => {
    const text = doc();
    const body = text.line(5).from;
    const { view, dispatch } = viewFor(text);
    focusBodyAt(view, body + 2);

    expect(dispatch).toHaveBeenCalledWith({
      selection: { anchor: body + 2 },
    });
  });

  it("keeps offset 0 in source mode, where the YAML is visible", () => {
    const { view, dispatch } = viewFor(doc(), "source");
    focusBodyAt(view, 0);

    expect(dispatch).toHaveBeenCalledWith({ selection: { anchor: 0 } });
  });

  it("does not steal focus from the inline title editor", () => {
    const input = document.createElement("input");
    input.setAttribute("data-basalt-inline-title", "true");
    document.body.appendChild(input);
    input.focus();

    const { view, dispatch, focus } = viewFor(doc());
    focusBodyAt(view, 5);

    expect(dispatch).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
  });

  it("does not steal focus from the leaf title editor", () => {
    const input = document.createElement("input");
    input.setAttribute("data-basalt-leaf-title", "true");
    document.body.appendChild(input);
    input.focus();

    const { view, dispatch, focus } = viewFor(doc());
    focusBodyAt(view, 5);

    expect(dispatch).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
  });

  it("transfers focus on an explicit title submit, even while the title input is active", () => {
    const input = document.createElement("input");
    input.setAttribute("data-basalt-inline-title", "true");
    document.body.appendChild(input);
    input.focus();

    const { view, dispatch, focus } = viewFor(doc());
    focusBodyAt(view, 5, true);

    expect(dispatch).toHaveBeenCalledWith({
      selection: { anchor: doc().line(5).from },
    });
    expect(focus).toHaveBeenCalledOnce();
  });
});
