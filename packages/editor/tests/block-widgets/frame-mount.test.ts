/**
 * The kernel owns the element CodeMirror measures. Every spec returns content;
 * the controller wraps it in one `.cm-block-frame`, and the frame — not the
 * spec's root — is what the height map sees. These tests mount the real specs
 * through the real editor stack, so a new widget is covered by adding a row.
 */
import { afterEach, describe, expect, it } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createEditorExtensions, readingExtensions } from "../../src/editor";
import {
  registerBlockLanguage,
  type BlockLanguageRegistration,
} from "../../src/index";
import { ensureCompleteParse, forceCompleteParse } from "../_helpers/force-complete-parse";
import { defineBlockWidget, type BlockWidgetSpec } from "../../src/block-widgets/registry";
import type { EditorConfig, FrontmatterModel } from "../../src/types";

function config(overrides: Partial<EditorConfig> = {}): EditorConfig {
  return {
    onFetchLinks: async () => [],
    onFetchTags: async () => [],
    onOpenLink: () => {},
    ...overrides,
  };
}

const mounted: EditorView[] = [];
const registrations: BlockLanguageRegistration[] = [];

function mount(doc: string, extensions: Extension[]): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions,
  });
  ensureCompleteParse(state);
  const view = new EditorView({ state, parent });
  forceCompleteParse(view);
  mounted.push(view);
  return view;
}

afterEach(() => {
  for (const view of mounted.splice(0)) {
    const parent = view.dom.parentElement;
    view.destroy();
    parent?.remove();
  }
  for (const registration of registrations.splice(0)) registration.dispose();
});

const frontmatterModel: FrontmatterModel = {
  entries: [],
  diagnostics: [],
  blockSpan: null,
};

interface Row {
  readonly name: string;
  readonly selector: string;
  readonly mount: () => EditorView;
}

const rows: readonly Row[] = [
  {
    name: "raw HTML block",
    selector: ".cm-live-html-block",
    mount: () =>
      mount(
        '<div class="card">hi</div>\n\nafter',
        createEditorExtensions(config()),
      ),
  },
  {
    name: "table",
    selector: ".cm-table-block",
    mount: () =>
      mount("| A |\n| --- |\n| x |\n\nafter", createEditorExtensions(config())),
  },
  {
    name: "reading code card",
    selector: ".cm-code-card",
    mount: () =>
      mount("```js\nconst answer = 42;\n```\n\nafter", readingExtensions({})),
  },
  {
    name: "mermaid",
    selector: ".cm-mermaid-container",
    mount: () =>
      mount(
        "```mermaid\ngraph TD\n  A-->B\n```\n\nafter",
        createEditorExtensions(config({ isMermaidTrusted: () => true })),
      ),
  },
  {
    name: "math",
    selector: ".cm-math-block",
    mount: () =>
      mount("$$\nx^2\n$$\n\nafter", createEditorExtensions(config())),
  },
  {
    name: "DQL query",
    selector: ".cm-dql-result",
    mount: () =>
      mount(
        "```dataview\nLIST\n```\n\nafter",
        createEditorExtensions(config()),
      ),
  },
  {
    name: "tasks query",
    selector: ".cm-task-result",
    mount: () =>
      mount(
        "```tasks\nnot done\n```\n\nafter",
        createEditorExtensions(config()),
      ),
  },
  {
    name: "media embed",
    selector: ".cm-embed-media",
    mount: () =>
      mount(
        "![[photo.png]]\n\nafter",
        createEditorExtensions(
          config({ resolveAsset: (target) => `asset:///vault/${target}` }),
        ),
      ),
  },
  {
    name: "drawing embed",
    selector: ".cm-embed-drawing",
    mount: () =>
      mount(
        "![[sketch.drawing.md]]\n\nafter",
        createEditorExtensions(
          config({
            getDrawingSvg: async () =>
              '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
          }),
        ),
      ),
  },
  {
    name: "frontmatter properties",
    selector: ".cm-frontmatter-properties",
    mount: () =>
      mount(
        "---\ntitle: Matrix\n---\n\nbody\n\nafter",
        createEditorExtensions(
          config({ parseFrontmatter: () => frontmatterModel }),
        ),
      ),
  },
  {
    name: "plugin block",
    selector: ".cm-plugin-block-root",
    mount: () => {
      const registration = registerBlockLanguage({
        id: `frame-matrix-${registrations.length}`,
        aliases: [`frame-card-${registrations.length}`],
        nodeName: "FrameCardBlock",
        className: "frame-card",
      });
      if (!registration) throw new Error("expected a plugin registration");
      registrations.push(registration);
      return mount(
        `\`\`\`frame-card-${registrations.length - 1}\nbody\n\`\`\`\n\nafter`,
        [
          ...createEditorExtensions(config()),
          defineBlockWidget(registration.spec),
        ],
      );
    },
  },
  {
    name: "thumbnail stub",
    selector: ".cm-thumbnail-block-stub",
    mount: () =>
      mount(
        "```dataview\nLIST\n```\n\nafter",
        readingExtensions({ thumbnail: true }),
      ),
  },
  {
    name: "mount-error fallback",
    selector: "[data-widget-error]",
    mount: () => {
      const failing: BlockWidgetSpec = {
        id: "frame-matrix-error",
        claim: (probe) => probe.node === "FencedCode",
        mount: () => {
          throw new Error("mount failed");
        },
        height: () => 40,
        events: "own",
        editTrigger: "explicit",
      };
      return mount(
        "```offline\nbody\n```\n\nafter",
        [...createEditorExtensions(config()), defineBlockWidget(failing)],
      );
    },
  },
];

function frameAround(view: EditorView, selector: string) {
  const content = view.contentDOM.querySelector<HTMLElement>(selector);
  expect(content, `no ${selector} mounted`).not.toBeNull();
  const frame = content!.closest<HTMLElement>(".cm-block-frame");
  expect(frame, `no frame around ${selector}`).not.toBeNull();
  return { content: content!, frame: frame! };
}

describe("kernel measured frame", () => {
  for (const row of rows) {
    it(`wraps the ${row.name} in one measured frame`, () => {
      const view = row.mount();
      const { content, frame } = frameAround(view, row.selector);

      expect(frame.classList.contains("cm-block-frame")).toBe(true);
      expect(frame.firstElementChild).toBe(content);
      expect(content.parentElement).toBe(frame);
      expect(view.contentDOM.contains(frame)).toBe(true);

      const style = getComputedStyle(frame);
      expect(style.marginTop).toBe("0px");
      expect(style.marginBottom).toBe("0px");
      expect(style.display).toBe("flow-root");
      expect(Number.parseFloat(style.paddingTop) || 0).toBe(0);
      expect(Number.parseFloat(style.paddingBottom) || 0).toBe(0);
    });
  }
});

describe("container shell is the frame", () => {
  it("adds shell classes to the same measured element inside a callout", () => {
    const doc = "> [!note] Formula\n> $$x^2$$\n\nafter";
    const view = mount(doc, createEditorExtensions(config()));
    const { content, frame } = frameAround(view, ".cm-math-block");

    expect(frame.classList.contains("cm-block-shell")).toBe(true);
    expect(frame.classList.contains("cm-callout-shell")).toBe(true);
    expect(frame.firstElementChild).toBe(content);
    expect(getComputedStyle(frame).paddingLeft).toBe("24px");
  });

  it("leaves a widget outside a container without shell classes", () => {
    const view = mount("$$x^2$$\n\nafter", createEditorExtensions(config()));
    const { frame } = frameAround(view, ".cm-math-block");

    expect(frame.classList.contains("cm-block-frame")).toBe(true);
    expect(frame.classList.contains("cm-block-shell")).toBe(false);
  });

  it("keeps one rhythm gap between stacked plugin blocks", () => {
    const alias = `frame-stack-${registrations.length}`;
    const registration = registerBlockLanguage({
      id: `frame-stack-${registrations.length}`,
      aliases: [alias],
      nodeName: "FrameStackBlock",
      className: "frame-stack",
    });
    if (!registration) throw new Error("expected a plugin registration");
    registrations.push(registration);
    const doc =
      `\`\`\`${alias}\nfirst\n\`\`\`\n\`\`\`${alias}\nsecond\n\`\`\`\n\nafter`;
    const view = mount(doc, [
      ...createEditorExtensions(config()),
      defineBlockWidget(registration.spec),
    ]);
    const roots = view.contentDOM.querySelectorAll<HTMLElement>(
      ".cm-plugin-block-root",
    );
    expect(roots).toHaveLength(2);
    expect(getComputedStyle(roots[0]).paddingTop).toBe("8px");
    expect(getComputedStyle(roots[1]).paddingTop).toBe("0px");
  });
});