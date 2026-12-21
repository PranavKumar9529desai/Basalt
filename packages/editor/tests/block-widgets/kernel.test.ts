/**
 * Kernel contracts that are easy to regress and impossible to see in a
 * rendered widget:
 *  - one widget per claimed node (arbitration),
 *  - `eq` is pure (no mutation),
 *  - `updateDOM` rejects a DOM it does not own (CM's reuse pass can offer any
 *    widget's DOM in the same line bucket),
 *  - `fetch: () => null` still mounts, in live and reading mode (reading mode
 *    and PDF export must render *something* without a host capability).
 */
import { describe, expect, it, vi } from "vitest";
import type { DecorationSet } from "@codemirror/view";
import { EditorView } from "@codemirror/view";
import {
  blockHostFacet,
  blockWidgetSpecsFacet,
  defineBlockWidget,
  invalidateBlockWidgets,
  type AnyBlockWidgetSpec,
  type BlockUi,
  type BlockWidgetSpec,
} from "../../src/block-widgets/registry";
import { warnOnBlockFrameVerticalMargin } from "../../src/block-widgets/root-geometry";
import { buildPreviewState } from "../../src/preview/collector";
import { renderModeFacet } from "../../src/preview/render-mode";
import { createEditorState } from "../_helpers/parse-markdown";
import { htmlBlockSpec } from "../../src/block-widgets/html-block";
import { tableBlockSpec } from "../../src/block-widgets/table-widget";
import { mathBlockSpec } from "../../src/block-widgets/math-widget";
import { drawingBlockSpec } from "../../src/block-widgets/drawing-widget";
import { frontmatterBlockWidget } from "../../src/block-widgets/frontmatter-block";
import type { BlockSource } from "../../src/block-widgets/registry";
import { lens } from "../../src/perf/lens";
import { phaseSpans } from "../../src/perf/lens/spans";

interface ProbeLike {
  node: string;
  info: string;
}

interface WidgetHandle {
  descriptor: {
    specId: string;
    key: string;
    source: { from: number; to: number; text: string };
  };
  eq(other: WidgetHandle): boolean;
  updateDOM(dom: HTMLElement): boolean;
  toDOM(view: EditorView): HTMLElement;
  destroy(dom: HTMLElement): void;
}

/** The kernel frame's content root: the element a spec returned. */
function contentOf(el: HTMLElement): HTMLElement {
  const content = el.firstElementChild as HTMLElement | null;
  if (!content) throw new Error("kernel frame has no content");
  return content;
}

function widgetsIn(decorations: DecorationSet): WidgetHandle[] {
  const out: WidgetHandle[] = [];
  decorations.between(0, 1e9, (_from, _to, deco) => {
    const widget = (deco.spec as { widget?: WidgetHandle }).widget;
    if (widget) out.push(widget);
  });
  return out;
}

const tableSpec: BlockWidgetSpec = {
  id: "kernel-table",
  claim: (probe: ProbeLike) => probe.node === "Table",
  mount: () => ({ el: document.createElement("div") }),
  height: () => 40,
  events: "own",
  editTrigger: "explicit",
};

const calloutLikeSpec: BlockWidgetSpec = {
  id: "kernel-quote",
  claim: (probe: ProbeLike) => probe.node === "Blockquote",
  mount: () => ({ el: document.createElement("div") }),
  height: () => 40,
  events: "editor",
  editTrigger: "explicit",
};

const offlineSpec: BlockWidgetSpec = {
  id: "kernel-offline",
  claim: (probe: ProbeLike) => probe.node === "FencedCode",
  fetch: () => null,
  mount: (_source, ui) => {
    const el = document.createElement("div");
    el.dataset.status = ui.state.status;
    return { el };
  },
  height: () => -1,
  events: "own",
};

function stateWith(doc: string, mode: "live" | "reading", spec: BlockWidgetSpec) {
  return createEditorState(doc, {
    selection: doc.length,
    extensions: [defineBlockWidget(spec), renderModeFacet.of(mode)],
  });
}

describe("arbitration", () => {
  it("emits exactly one widget when two specs claim the same node", () => {
    const dup: BlockWidgetSpec = { ...tableSpec, id: "kernel-table-2" };
    const state = createEditorState("| A |\n|---|\n| x |", {
      selection: 0,
      extensions: [
        blockWidgetSpecsFacet.of(dup),
        blockWidgetSpecsFacet.of(tableSpec),
      ],
    });
    const widgets = widgetsIn(buildPreviewState(state, false).decorations);
    expect(widgets).toHaveLength(1);
  });
});

describe("eq", () => {
  it("compares identity without mutating either widget", () => {
    const before = "| A |\n|---|\n| x |";
    const after = `intro\n\n${before}`;
    const first = widgetsIn(
      buildPreviewState(stateWith(before, "live", tableSpec), false).decorations,
    )[0];
    const second = widgetsIn(
      buildPreviewState(stateWith(after, "live", tableSpec), false).decorations,
    )[0];
    const firstBefore = { ...first.descriptor.source };
    const secondBefore = { ...second.descriptor.source };

    expect(first.eq(second)).toBe(true);
    expect(second.eq(first)).toBe(true);

    expect(first.descriptor.source).toEqual(firstBefore);
    expect(second.descriptor.source).toEqual(secondBefore);
  });

  it("distinguishes content and render mode", () => {
    const a = widgetsIn(
      buildPreviewState(
        stateWith("| A |\n|---|\n| x |", "live", tableSpec),
        false,
      ).decorations,
    )[0];
    const b = widgetsIn(
      buildPreviewState(
        stateWith("| A |\n|---|\n| y |", "live", tableSpec),
        false,
      ).decorations,
    )[0];
    const reading = widgetsIn(
      buildPreviewState(
        stateWith("| A |\n|---|\n| x |", "reading", tableSpec),
        false,
      ).decorations,
    )[0];
    expect(a.eq(b)).toBe(false);
    expect(a.eq(reading)).toBe(false);
  });
});

describe("updateDOM", () => {
  it("rejects a DOM with no controller and a mismatched descriptor", () => {
    const doc = "| A |\n|---|\n| x |\n\n> [!note] hi\n> body";
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [
        defineBlockWidget(tableSpec),
        defineBlockWidget(calloutLikeSpec),
      ],
    });
    const [table, quote] = widgetsIn(
      buildPreviewState(state, false).decorations,
    );
    expect(table.descriptor.specId).toBe("kernel-table");
    expect(quote.descriptor.specId).toBe("kernel-quote");

    const view = new EditorView({ state });
    try {
      // Foreign DOM (never registered) is refused.
      expect(table.updateDOM(document.createElement("div"))).toBe(false);

      const tableDom = table.toDOM(view);
      // Same DOM, different spec id: refused (CM may offer it in a bucket).
      expect(quote.updateDOM(tableDom)).toBe(false);
      // Same id + key: adopted.
      expect(table.updateDOM(tableDom)).toBe(true);
    } finally {
      view.destroy();
    }
  });
});

describe("updateDOM mode identity", () => {
  it("refuses a DOM built for the other render mode", () => {
    const doc = "| A |\n|---|\n| x |\n\ntail";
    const liveState = stateWith(doc, "live", tableSpec);
    const readingState = stateWith(doc, "reading", tableSpec);
    const live = widgetsIn(
      buildPreviewState(liveState, false).decorations,
    )[0];
    const reading = widgetsIn(
      buildPreviewState(readingState, false).decorations,
    )[0];
    expect(live.descriptor.key).toBe(reading.descriptor.key);

    const view = new EditorView({ state: liveState });
    try {
      const liveDom = live.toDOM(view);
      // Same id + key but a different mode: the live-only chrome must not be
      // adopted by a reading-mode widget.
      expect(reading.updateDOM(liveDom)).toBe(false);
      expect(live.updateDOM(liveDom)).toBe(true);
    } finally {
      view.destroy();
    }
  });
});

describe("unavailable data source", () => {
  it("still mounts in live mode with idle state", () => {
    const doc = "```offline\nbody\n```\n\ntail";
    const state = stateWith(doc, "live", offlineSpec);
    const widget = widgetsIn(buildPreviewState(state, false).decorations)[0];
    expect(widget).toBeDefined();

    const view = new EditorView({ state });
    try {
      const el = widget.toDOM(view);
      expect(contentOf(el).dataset.status).toBe("idle");
    } finally {
      view.destroy();
    }
  });

  it("still mounts in reading mode with idle state", () => {
    const doc = "```offline\nbody\n```\n\ntail";
    const state = stateWith(doc, "reading", offlineSpec);
    const widget = widgetsIn(buildPreviewState(state, false).decorations)[0];
    expect(widget).toBeDefined();

    const view = new EditorView({ state });
    try {
      const el = widget.toDOM(view);
      expect(contentOf(el).dataset.status).toBe("idle");
    } finally {
      view.destroy();
    }
  });
});

describe("ported spec heights", () => {
  const source = (text: string): BlockSource => ({
    text,
    content: text,
    prefix: "",
    body: text,
    info: "",
    from: 0,
    to: text.length,
    mode: "live",
    raw: false,
    revealed: false,
    write: (content) => content,
  });

  it("measures every built-in spec above zero", () => {
    expect(tableBlockSpec.height(source("| A |\n|---|\n| x |"))).toBeGreaterThan(
      0,
    );
    expect(mathBlockSpec.height(source("$$x$$"))).toBeGreaterThan(0);
    expect(
      frontmatterBlockWidget.height(source("---\ntitle: x\n---")),
    ).toBeGreaterThan(0);
    expect(htmlBlockSpec.height(source("<div>x</div>"))).toBeGreaterThan(0);
    expect(drawingBlockSpec.height(source("[[d.excalidraw]]"))).toBeGreaterThan(0);
  });

  it("declares explicit event ownership for every ported spec", () => {
    for (const spec of [
      htmlBlockSpec,
      tableBlockSpec,
      mathBlockSpec,
      drawingBlockSpec,
    ]) {
      expect(["own", "editor"]).toContain(spec.events);
    }
  });
});

describe("data plane", () => {
  function dataSpec() {
    const statuses: string[] = [];
    let loads = 0;
    const spec: BlockWidgetSpec<string> = {
      id: "kernel-data",
      claim: (probe: ProbeLike) => probe.node === "FencedCode",
      fetch: () => ({
        key: "kernel-data:key",
        load: async () => {
          loads += 1;
          return `value-${loads}`;
        },
      }),
      mount: (_source, ui) => {
        statuses.push(`mount:${ui.state.status}`);
        return {
          el: document.createElement("div"),
          update: (_source, next) => {
            statuses.push(next.state.status);
          },
        };
      },
      height: () => -1,
      events: "own",
      editTrigger: "explicit",
    };
    return { spec, statuses, loads: () => loads };
  }

  it("does not fetch while the host is indexing", async () => {
    const { spec, statuses, loads } = dataSpec();
    let indexing = true;
    const doc = "```offline\nbody\n```\n\ntail";
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [
        defineBlockWidget(spec),
        blockHostFacet.of({ isIndexing: () => indexing }),
      ],
    });
    const view = new EditorView({ state });
    try {
      const widget = widgetsIn(buildPreviewState(state, false).decorations)[0];
      widget.toDOM(view);
      await Promise.resolve();
      expect(loads()).toBe(0);
      expect(statuses).toEqual(["mount:loading"]);

      indexing = false;
      invalidateBlockWidgets(view);
      await vi.waitFor(() => expect(statuses).toContain("ready"));
      expect(loads()).toBe(1);
    } finally {
      view.destroy();
    }
  });

  it("loads on mount, updates in place, and refetches on invalidation", async () => {
    const { spec, statuses, loads } = dataSpec();
    const doc = "```offline\nbody\n```\n\ntail";
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [defineBlockWidget(spec)],
    });
    const view = new EditorView({ state });
    try {
      const widget = widgetsIn(buildPreviewState(state, false).decorations)[0];
      expect(widget).toBeDefined();
      widget.toDOM(view);

      await vi.waitFor(() => expect(statuses).toContain("ready"));
      expect(statuses[0]).toBe("mount:loading");
      expect(loads()).toBe(1);

      invalidateBlockWidgets(view);
      await vi.waitFor(() => expect(statuses.filter((s) => s === "ready")).toHaveLength(2));
      expect(loads()).toBe(2);
    } finally {
      view.destroy();
    }
  });
});

describe("shared load lifetime", () => {
  let keySequence = 0;

  function sharedSpec(load: (signal: AbortSignal) => Promise<string>) {
    const key = `shared-load:${++keySequence}`;
    const spec: BlockWidgetSpec<string> = {
      id: "kernel-shared",
      claim: (probe: ProbeLike) => probe.node === "FencedCode",
      fetch: () => ({ key, load }),
      mount: (_source, ui) => {
        const el = document.createElement("div");
        el.dataset.status = ui.state.status;
        return {
          el,
          update: (_source, next) => {
            el.dataset.status = next.state.status;
            if (next.state.status === "ready") {
              el.dataset.value = next.state.value;
            }
          },
        };
      },
      height: () => -1,
      events: "own",
      editTrigger: "explicit",
    };
    return spec;
  }

  function mountIn(spec: AnyBlockWidgetSpec) {
    const doc = "```shared\nbody\n```\n\ntail";
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [defineBlockWidget(spec)],
    });
    const view = new EditorView({ state });
    const widget = widgetsIn(buildPreviewState(state, false).decorations)[0];
    const el = widget.toDOM(view);
    return { view, widget, el };
  }

  it("keeps the other subscriber alive when one pane disposes", async () => {
    let resolveLoad!: (value: string) => void;
    let aborts = 0;
    const spec = sharedSpec(
      (signal) =>
        new Promise<string>((resolve) => {
          resolveLoad = resolve;
          signal.addEventListener("abort", () => {
            aborts += 1;
          });
        }),
    );

    const first = mountIn(spec);
    const second = mountIn(spec);

    // One tab closes: only its subscription goes away.
    first.widget.destroy(first.el);
    expect(aborts).toBe(0);

    resolveLoad("value");
    await vi.waitFor(() =>
      expect(contentOf(second.el).dataset.status).toBe("ready"),
    );
    expect(contentOf(second.el).dataset.value).toBe("value");
    expect(aborts).toBe(0);

    second.widget.destroy(second.el);
    first.view.destroy();
    second.view.destroy();
  });

  it("aborts the shared load exactly once when the last subscriber leaves", async () => {
    let aborts = 0;
    const spec = sharedSpec(
      (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            aborts += 1;
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    );

    const first = mountIn(spec);
    const second = mountIn(spec);
    await Promise.resolve();
    expect(aborts).toBe(0);

    first.widget.destroy(first.el);
    expect(aborts).toBe(0);

    second.widget.destroy(second.el);
    expect(aborts).toBe(1);

    first.view.destroy();
    second.view.destroy();
  });
});

describe("position freshness", () => {
  it("keeps block-relative edits correct after text is typed above the block", () => {
    let captured: BlockUi<unknown> | null = null;
    const spec: BlockWidgetSpec = {
      id: "kernel-edit",
      claim: (probe: ProbeLike) => probe.node === "FencedCode",
      mount: (_source, ui) => {
        captured = ui;
        return { el: document.createElement("div") };
      },
      height: () => -1,
      events: "own",
      editTrigger: "explicit",
    };

    const doc = "top\n\n```offline\nbody\n```";
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [defineBlockWidget(spec)],
    });
    const view = new EditorView({ state });
    try {
      const widget = widgetsIn(buildPreviewState(state, false).decorations)[0];
      widget.toDOM(view);
      expect(captured).not.toBeNull();

      // Type above the block: the mounted controller must follow the span.
      view.dispatch({ changes: { from: 0, insert: "PREFIX " } });
      expect(view.state.doc.toString().startsWith("PREFIX top")).toBe(true);

      const blockStart = view.state.doc.toString().indexOf("```offline");
      const bodyStart = blockStart + "```offline\n".length;
      const ui = captured!;
      expect(
        ui.edit({
          from: "```offline\n".length,
          to: "```offline\n".length + 4,
          insert: "BODY",
          expect: "body",
        }),
      ).toBe(true);
      expect(view.state.doc.toString()).toBe(
        "PREFIX top\n\n```offline\nBODY\n```",
      );
      expect(view.state.doc.toString().slice(bodyStart, bodyStart + 4)).toBe(
        "BODY",
      );

      // Out-of-range relative offsets are rejected, never clamped.
      expect(ui.edit({ from: 0, to: 999, insert: "x" })).toBe(false);
      expect(ui.edit({ from: 5, to: 2, insert: "x" })).toBe(false);
      expect(ui.edit({ from: -1, to: 2, insert: "x" })).toBe(false);
    } finally {
      view.destroy();
    }
  });

  it("moves the start past text inserted exactly at the block boundary", () => {
    let captured: BlockUi<unknown> | null = null;
    const spec: BlockWidgetSpec = {
      id: "kernel-boundary",
      claim: (probe: ProbeLike) => probe.node === "FencedCode",
      mount: (_source, ui) => {
        captured = ui;
        return { el: document.createElement("div") };
      },
      height: () => -1,
      events: "own",
      editTrigger: "explicit",
    };

    const doc = "```offline\nbody\n```";
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [defineBlockWidget(spec)],
    });
    const view = new EditorView({ state });
    try {
      const widget = widgetsIn(buildPreviewState(state, false).decorations)[0];
      widget.toDOM(view);

      // The block begins at offset 0: inserted text is *before* it, so the
      // span must move with it rather than staying at 0.
      view.dispatch({ changes: { from: 0, insert: "# Title\n\n" } });
      expect(view.state.doc.toString()).toBe(`${"# Title\n\n"}${doc}`);

      const ui = captured!;
      expect(
        ui.edit({
          from: "```offline\n".length,
          to: "```offline\n".length + 4,
          insert: "BODY",
          expect: "body",
        }),
      ).toBe(true);
      expect(view.state.doc.toString()).toBe(
        `# Title\n\n\`\`\`offline\nBODY\n\`\`\``,
      );
    } finally {
      view.destroy();
    }
  });
});

describe("remount teardown", () => {
  it("runs the replaced mount's disposers before showing the error box", () => {
    const disposed: number[] = [];
    let mounts = 0;
    const spec: BlockWidgetSpec = {
      id: "kernel-remount",
      claim: (probe: ProbeLike) => probe.node === "FencedCode",
      mount: (_source, ui) => {
        mounts += 1;
        // First mount succeeds and registers a disposer; the remount throws.
        if (mounts > 1) throw new Error("remount failed");
        const n = mounts;
        ui.onDispose(() => disposed.push(n));
        return {
          el: document.createElement("div"),
          update() {
            throw new Error("update failed");
          },
        };
      },
      height: () => -1,
      events: "own",
      editTrigger: "explicit",
    };

    const doc = "```offline\nbody\n```\n\ntail";
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [defineBlockWidget(spec)],
    });
    const view = new EditorView({ state });
    const widget = widgetsIn(buildPreviewState(state, false).decorations)[0];
    const el = widget.toDOM(view);
    document.body.appendChild(el);
    try {
      // A mapped span fires `update` on the mounted handle; it throws, the
      // remount throws too, and the controller falls back to the error box.
      view.dispatch({ changes: { from: 0, insert: "ABOVE\n\n" } });

      expect(disposed).toEqual([1]);
      expect(document.body.querySelector("[data-widget-error]")).not.toBeNull();
    } finally {
      el.remove();
      view.destroy();
    }
    // Destroying the view must not run the same disposer twice.
    expect(disposed).toEqual([1]);
  });
});

describe("explicit null span", () => {
  it("claims the node but emits no widget", () => {
    const spec: BlockWidgetSpec = {
      id: "kernel-decline",
      claim: (probe: ProbeLike) => probe.node === "FencedCode",
      span: () => null,
      mount: () => ({ el: document.createElement("div") }),
      height: () => -1,
      events: "own",
    };
    const doc = "```declined\nbody\n```\n\ntail";
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [defineBlockWidget(spec)],
    });
    const widgets = widgetsIn(
      buildPreviewState(state, false).decorations,
    ).filter((widget) => widget.descriptor?.specId === "kernel-decline");
    expect(widgets).toHaveLength(0);
  });
});

describe("lazy body materialisation", () => {
  it("reports the same probe info/bodyLength and the same body once claimed", () => {
    // Assigned from inside the spec's callbacks, which control-flow analysis
    // cannot see; `!` states the test's own guarantee that they ran.
    let probeSeen!: { info: string; bodyLength: number };
    let sourceSeen!: BlockSource;
    const spec: BlockWidgetSpec = {
      id: "kernel-probe",
      claim: (probe: { node: string; info: string; bodyLength: number }) => {
        if (probe.node !== "FencedCode") return false;
        probeSeen = { info: probe.info, bodyLength: probe.bodyLength };
        return true;
      },
      mount: (source) => {
        sourceSeen = source;
        return { el: document.createElement("div") };
      },
      height: () => -1,
      events: "own",
      editTrigger: "explicit",
    };
    const doc = "```X-Card\nbody\n```\n\ntail";
    const state = createEditorState(doc, {
      selection: doc.length,
      extensions: [defineBlockWidget(spec)],
    });
    const widget = widgetsIn(
      buildPreviewState(state, false).decorations,
    )[0];
    const view = new EditorView({ state });
    try {
      widget.toDOM(view);
    } finally {
      view.destroy();
    }
    expect(probeSeen).toEqual({ info: "x-card", bodyLength: 4 });
    expect(sourceSeen.body).toBe("body");
    expect(sourceSeen.text).toBe("```X-Card\nbody\n```");
  });
});

describe("diagnostic phase spans", () => {
  const doc = "| A |\n|---|\n| x |";

  it("attributes widget DOM work to a labelled span while attached", () => {
    const state = stateWith(doc, "live", tableSpec);
    const widget = widgetsIn(buildPreviewState(state, false).decorations)[0];
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state, parent });
    try {
      lens.attach(view);
      widget.toDOM(view);

      const span = phaseSpans().find((s) => s.phase === "widget-dom");
      expect(span).toBeDefined();
      expect(span?.label).toContain("diagnostic");
    } finally {
      lens.detach();
      view.destroy();
      parent.remove();
    }
  });

  it("records no widget DOM span while unattached", () => {
    lens.detach();
    const state = stateWith(doc, "live", tableSpec);
    const widget = widgetsIn(buildPreviewState(state, false).decorations)[0];
    const view = new EditorView({ state });
    try {
      widget.toDOM(view);
      expect(phaseSpans().filter((s) => s.phase === "widget-dom")).toEqual([]);
    } finally {
      view.destroy();
    }
  });
});

describe("dev margin probe", () => {
  it("names the frame when a margin reaches it and stays silent otherwise", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const dirty = document.createElement("div");
    dirty.className = "cm-block-frame";
    dirty.style.marginTop = "8px";
    document.body.appendChild(dirty);
    const clean = document.createElement("div");
    clean.className = "cm-block-frame";
    clean.style.marginTop = "0";
    document.body.appendChild(clean);
    try {
      warnOnBlockFrameVerticalMargin(dirty, "kernel-probe-dirty");
      await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
      const message = String(error.mock.calls[0][0]);
      expect(message).toContain("kernel-probe-dirty");
      expect(message).toContain("frame");

      warnOnBlockFrameVerticalMargin(clean, "kernel-probe-clean");
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(error).toHaveBeenCalledTimes(1);
    } finally {
      error.mockRestore();
      dirty.remove();
      clean.remove();
    }
  });
});