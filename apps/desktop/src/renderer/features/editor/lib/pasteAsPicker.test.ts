import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AmbiguousPasteRequest } from "@workspace/editor/paste-extension";
import type * as PasteAsPickerModule from "./pasteAsPicker";

function makeRequest(
  overrides: Partial<AmbiguousPasteRequest> = {},
): AmbiguousPasteRequest {
  return {
    options: [
      { id: "keep-formatting", label: "Keep formatting" },
      { id: "plain-text", label: "Plain text" },
    ],
    defaultId: "keep-formatting",
    anchor: { x: 10, y: 20 },
    ...overrides,
  };
}

describe("pasteAsPicker store", () => {
  let mod: typeof PasteAsPickerModule;
  let request: AmbiguousPasteRequest;

  beforeEach(async () => {
    vi.resetModules();
    mod = await import("./pasteAsPicker");
    mod.installPasteAsPickerStore(mod.createPasteAsPickerStore());
    request = makeRequest();
  });

  it("records the pending request and exposes it", () => {
    expect(mod.getPendingPasteAs()).toBeNull();
    mod.showPasteAsPicker(request, vi.fn());
    expect(mod.getPendingPasteAs()?.request).toBe(request);
  });

  it("choosing resolves with the picked flavor and clears pending", () => {
    const resolve = vi.fn();
    mod.showPasteAsPicker(request, resolve);
    mod.choosePasteAs("plain-text");
    expect(resolve).toHaveBeenCalledWith("plain-text");
    expect(mod.getPendingPasteAs()).toBeNull();
  });

  it("dismissing resolves with null (keep default) and clears pending", () => {
    const resolve = vi.fn();
    mod.showPasteAsPicker(request, resolve);
    mod.dismissPasteAsPicker();
    expect(resolve).toHaveBeenCalledWith(null);
    expect(mod.getPendingPasteAs()).toBeNull();
  });

  it("subscribers are notified when a request lands", () => {
    const listener = vi.fn();
    const unsubscribe = mod.subscribePasteAsPicker(listener);
    mod.showPasteAsPicker(request, vi.fn());
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    mod.showPasteAsPicker({ ...request, defaultId: "plain-text" }, vi.fn());
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("no-ops when nothing is pending", () => {
    expect(() => mod.choosePasteAs("plain-text")).not.toThrow();
    expect(() => mod.dismissPasteAsPicker()).not.toThrow();
  });
});

describe("paste provenance", () => {
  let mod: typeof PasteAsPickerModule;

  beforeEach(async () => {
    vi.resetModules();
    mod = await import("./pasteAsPicker");
    mod.installPasteAsPickerStore(mod.createPasteAsPickerStore());
  });

  it.each([
    ["https://claude.ai/chat/abc", "Pasted from Claude"],
    ["https://chatgpt.com/c/123", "Pasted from ChatGPT"],
    ["https://chat.openai.com/c/123", "Pasted from ChatGPT"],
    ["https://gemini.google.com/app/xyz", "Pasted from Gemini"],
    ["https://chat.deepseek.com/a/chat/s/1", "Pasted from DeepSeek"],
    ["https://www.perplexity.ai/search?q=x", "Pasted from Perplexity"],
  ])("maps %s to %s", (url, expected) => {
    expect(mod.pasteProvenanceLabel(url)).toBe(expected);
  });

  it("falls back to a web page for an unlisted host", () => {
    expect(mod.pasteProvenanceLabel("https://example.com/post")).toBe(
      "Pasted from a web page",
    );
  });

  it("never matches a lookalike host by substring", () => {
    expect(mod.vendorForHost("claude.ai.evil.com")).toBeNull();
    expect(mod.pasteProvenanceLabel("https://claude.ai.evil.com/x")).toBe(
      "Pasted from a web page",
    );
    expect(mod.pasteProvenanceLabel("https://notclaude.ai/x")).toBe(
      "Pasted from a web page",
    );
  });

  it("is silent when the source is unknown", () => {
    expect(mod.pasteProvenanceLabel(null)).toBeNull();
    expect(mod.pasteProvenanceLabel(undefined)).toBeNull();
    expect(mod.pasteProvenanceLabel("")).toBeNull();
    expect(mod.pasteProvenanceLabel("not a url")).toBeNull();
    expect(mod.pasteProvenanceLabel("file:///home/x.html")).toBeNull();
  });
});

describe("paste chooser options", () => {
  let mod: typeof PasteAsPickerModule;

  beforeEach(async () => {
    vi.resetModules();
    mod = await import("./pasteAsPicker");
    mod.installPasteAsPickerStore(mod.createPasteAsPickerStore());
  });

  it("names the lane the paste took", () => {
    const token = mod.beginPaste("https://claude.ai/x");
    mod.recordPasteOutcome(token, { lane: "markdown" });
    const options = mod.pasteChooserOptions(
      makeRequest(),
      mod.getPasteOutcome(),
    );
    expect(options.map((o) => o.label)).toEqual([
      "Markdown (cleaned)",
      "Plain text",
    ]);
    expect(options.map((o) => o.id)).toEqual(["keep-formatting", "plain-text"]);
    expect(options.find((o) => o.isDefault)?.id).toBe("keep-formatting");
  });

  it("offers 'Keep interactive' for a widget lane", () => {
    const token = mod.beginPaste(null);
    mod.recordPasteOutcome(token, { lane: "widgetAsset" });
    const options = mod.pasteChooserOptions(
      makeRequest(),
      mod.getPasteOutcome(),
    );
    expect(options[0].label).toBe("Keep interactive");
  });

  it("omits the option it cannot honour instead of disabling it", () => {
    const token = mod.beginPaste(null);
    mod.recordPasteOutcome(token, {
      lane: "widgetAsset",
      widgetUnsupported: true,
    });
    const options = mod.pasteChooserOptions(
      makeRequest({ defaultId: "plain-text" }),
      mod.getPasteOutcome(),
    );
    expect(options.map((o) => o.id)).toEqual(["plain-text"]);
    expect(options[0].isDefault).toBe(true);
  });

  it("keeps the request labels when no lane is known yet", () => {
    const options = mod.pasteChooserOptions(makeRequest(), null);
    expect(options.map((o) => o.label)).toEqual(["Keep formatting", "Plain text"]);
  });
});

describe("paste warnings", () => {
  let mod: typeof PasteAsPickerModule;

  beforeEach(async () => {
    vi.resetModules();
    mod = await import("./pasteAsPicker");
    mod.installPasteAsPickerStore(mod.createPasteAsPickerStore());
  });

  it("collapses N failed images into one line", () => {
    const token = mod.beginPaste(null);
    mod.recordPasteOutcome(token, { failedMedia: 7 });
    const warnings = mod.pasteWarnings(mod.getPasteOutcome());
    expect(warnings).toHaveLength(1);
    expect(warnings[0].text).toBe(
      "7 images could not be saved — they may expire",
    );
  });

  it("stays singular for one failed image", () => {
    const token = mod.beginPaste(null);
    mod.recordPasteOutcome(token, { failedMedia: 1 });
    expect(mod.pasteWarnings(mod.getPasteOutcome())[0].text).toBe(
      "1 image could not be saved — they may expire",
    );
  });

  it("reports an unsupported widget once", () => {
    const token = mod.beginPaste(null);
    mod.recordPasteOutcome(token, {
      lane: "widgetAsset",
      widgetUnsupported: true,
    });
    const warnings = mod.pasteWarnings(mod.getPasteOutcome());
    expect(warnings.map((w) => w.id)).toEqual(["widget"]);
  });

  it("dismisses a warning until the next paste", () => {
    const token = mod.beginPaste(null);
    mod.recordPasteOutcome(token, { failedMedia: 2 });
    mod.dismissPasteWarning("media");
    expect(mod.visiblePasteWarnings()).toEqual([]);

    // The dismissal is per paste: a fresh paste starts clean.
    const next = mod.beginPaste(null);
    mod.recordPasteOutcome(next, { failedMedia: 2 });
    expect(mod.visiblePasteWarnings()).toHaveLength(1);
  });

  it("clears the previous paste's outcome on a new paste", () => {
    const first = mod.beginPaste("https://claude.ai/x");
    mod.recordPasteOutcome(first, { failedMedia: 3 });
    mod.beginPaste("https://chatgpt.com/c/1");
    const outcome = mod.getPasteOutcome();
    expect(outcome?.sourceUrl).toBe("https://chatgpt.com/c/1");
    expect(outcome?.failedMedia).toBe(0);
    expect(mod.visiblePasteWarnings()).toEqual([]);
  });

  it("ignores results from a previous paste", () => {
    const stale = mod.beginPaste(null);
    const fresh = mod.beginPaste(null);
    expect(fresh).not.toBe(stale);
    mod.recordPasteOutcome(stale, { failedMedia: 5 });
    expect(mod.getPasteOutcome()?.failedMedia).toBe(0);
  });
});
