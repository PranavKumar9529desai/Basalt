import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isBlockLanguageTag,
  registerBlockLanguage,
  type BlockLanguageRegistration,
} from "../../src/index";
import type {
  BlockHost,
  BlockSource,
  BlockUi,
  BlockWidgetSpec,
} from "../../src/block-widgets/registry";

const probe = (
  node: string,
  info: string,
  bodyLength = 3,
  raw = false,
) => ({ node, info, bodyLength, raw });

function source(text: string): BlockSource {
  const firstBreak = text.indexOf("\n");
  const lastBreak = text.lastIndexOf("\n");
  return {
    text,
    content: text,
    prefix: "",
    body: lastBreak > firstBreak ? text.slice(firstBreak + 1, lastBreak) : "",
    info: /^```([^\s]*)/.exec(text)?.[1] ?? "",
    from: 0,
    to: text.length,
    mode: "live",
    raw: false,
    revealed: false,
    write: (content: string) => content,
  };
}

function uiStub(host: BlockHost = {}): BlockUi<never> & { revealed: number } {
  const stub = {
    revealed: 0,
    signal: new AbortController().signal,
    state: { status: "idle" as const },
    host,
    lineAt: (pos: number) => ({ from: pos, to: pos, number: 1, text: "" }),
    edit: () => false,
    reveal: () => {
      stub.revealed += 1;
    },
    measure: () => {},
    onDispose: () => {},
  };
  return stub;
}

const registrations: BlockLanguageRegistration[] = [];
let nextId = 0;

/** Registration is the only way to obtain a plugin widget spec. */
const buildSpec = (
  config: {
    tag: string;
    nodeName?: string;
    className?: string;
    template?: string;
  },
): BlockWidgetSpec => {
  const registration = registerBlockLanguage({
    id: `test-plugin-${nextId++}`,
    aliases: [config.tag],
    nodeName: config.nodeName ?? "XCardBlock",
    className: config.className,
    template: config.template,
  });
  if (registration === null) throw new Error("expected a registered plugin spec");
  registrations.push(registration);
  return registration.spec;
};

const mountText = (
  config: Parameters<typeof buildSpec>[0],
  doc: string,
): HTMLElement => buildSpec(config).mount!(source(doc), uiStub()).el;

afterEach(() => {
  for (const registration of registrations.splice(0)) registration.dispose();
});

describe("plugin block-language widget", () => {
  describe("tag validation", () => {
    it("refuses built-in aliases case-insensitively, with one warning naming the owner", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        expect(
          registerBlockLanguage({
            id: "test-tasks-imposter",
            aliases: ["Tasks"],
            nodeName: "FakeTasksBlock",
          }),
        ).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain("tasks block language");
        expect(
          registerBlockLanguage({
            id: "test-dql-imposter",
            aliases: [" dql "],
            nodeName: "FakeDqlBlock",
          }),
        ).toBeNull();
        expect(warn).toHaveBeenCalledTimes(2);
        expect(warn.mock.calls[1][0]).toContain("dql block language");
      } finally {
        warn.mockRestore();
      }
    });

    it("refuses an empty tag", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        expect(
          registerBlockLanguage({
            id: "test-empty",
            aliases: ["   "],
            nodeName: "EmptyBlock",
          }),
        ).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0]).toContain("non-empty");
      } finally {
        warn.mockRestore();
      }
    });
  });

  describe("claim", () => {
    it("claims only its registered typed node, never a fence tag literal", () => {
      const spec = buildSpec({ tag: "x-card" });
      expect(spec.claim(probe("XCardBlock", "x-card"))).toBe(true);
      expect(spec.claim(probe("FencedCode", "x-card"))).toBe(false);
      expect(spec.claim(probe("DqlQuery", "x-card"))).toBe(false);
      expect(spec.claim(probe("Paragraph", "x-card"))).toBe(false);
    });

    it("normalises the tag case at registration", () => {
      buildSpec({ tag: " X-Card " });
      expect(isBlockLanguageTag("x-card")).toBe(true);
    });

    it("declines an empty body", () => {
      const spec = buildSpec({ tag: "x-card" });
      expect(spec.claim(probe("XCardBlock", "x-card", 0))).toBe(false);
    });
  });

  describe("kernel metadata", () => {
    it("declares a positive height estimate, editor-owned events and the fence span", () => {
      const spec = buildSpec({ tag: "x-card" });
      const s = source("```x-card\nbody\n```");
      expect(spec.height(s)).toBeGreaterThan(0);
      expect(spec.events).toBe("editor");
      expect(spec.reveal).toBeUndefined();
      expect(spec.span!(s)).toEqual({ from: s.from, to: s.to });
    });
  });

  describe("mount", () => {
    it("renders the escaped body in a container with no extra class", () => {
      const root = mountText({ tag: "x-card" }, "```x-card\n<h1>safe</h1>\n```");
      expect(root.className).toBe("cm-plugin-block-root");
      const container = root.querySelector(".cm-plugin-block");
      expect(container?.className).toBe("cm-plugin-block");
      const pre = root.querySelector(".cm-plugin-block-body");
      expect(pre).not.toBeNull();
      expect(pre!.innerHTML).toContain("&lt;h1&gt;safe&lt;/h1&gt;");
      expect(root.querySelector("h1")).toBeNull();
    });

    it("applies config.className to the container", () => {
      const root = mountText(
        { tag: "x-card", className: "my-card" },
        "```x-card\nbody\n```",
      );
      expect(root.querySelector(".cm-plugin-block")?.className).toBe(
        "cm-plugin-block my-card",
      );
    });

    it("interpolates the escaped body into the sanitized template", () => {
      const el = mountText(
        { tag: "x-card", template: '<div class="wrap">{{body}}</div>' },
        "```x-card\nhello\n```",
      );
      expect(el.querySelector(".wrap")).not.toBeNull();
      expect(el.querySelector(".wrap")!.innerHTML).toContain("hello");
    });

    it("sanitizes the template at mount (never in the build)", () => {
      const el = mountText(
        { tag: "x-card", template: "<img src=x onerror=alert(1)>{{body}}" },
        "```x-card\nbody\n```",
      );
      expect(el.innerHTML).not.toContain("onerror");
    });

    it("reveals the raw source when the rendered block is clicked", () => {
      const spec = buildSpec({ tag: "x-card" });
      const ui = uiStub();
      const mounted = spec.mount!(source("```x-card\nbody\n```"), ui);
      mounted.el.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
      );
      expect((ui as unknown as { revealed: number }).revealed).toBe(1);
    });
  });
});
