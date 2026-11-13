import { describe, expect, it } from "vitest";

import type { AssetEmbedChange } from "./noteIO";
import { assetEmbedChanges } from "./noteIO";

/** Left-to-right application, so assertions compare document text, not offsets. */
function apply(doc: string, changes: AssetEmbedChange[]): string {
  return changes
    .slice()
    .sort((a, b) => b.from - a.from)
    .reduce((text, change) => text.slice(0, change.from) + change.insert + text.slice(change.to), doc);
}

describe("assetEmbedChanges", () => {
  const path = new Map([["https://cdn.claudeusercontent.com/chart.png", "_attachments/chart.png"]]);

  it("rewrites a mapped image target into a vault embed", () => {
    const doc = "Intro\n\n![chart](https://cdn.claudeusercontent.com/chart.png)\n";
    expect(apply(doc, assetEmbedChanges(doc, path))).toBe(
      "Intro\n\n![[_attachments/chart.png|chart]]\n",
    );
  });

  it("rewrites an inline data URI target", () => {
    const data = new Map([["data:image/png;base64,AAAA", "_attachments/pasted-image.png"]]);
    const doc = "![shot](data:image/png;base64,AAAA)";
    expect(apply(doc, assetEmbedChanges(doc, data))).toBe("![[_attachments/pasted-image.png|shot]]");
  });

  it("leaves URLs without a written file untouched", () => {
    const doc = "![other](https://example.com/x.png)";
    expect(assetEmbedChanges(doc, path)).toEqual([]);
  });

  it("keeps surrounding prose and rewrites every occurrence", () => {
    const doc =
      "A ![chart](https://cdn.claudeusercontent.com/chart.png)\nB ![chart](https://cdn.claudeusercontent.com/chart.png)";
    expect(apply(doc, assetEmbedChanges(doc, path))).toBe(
      "A ![[_attachments/chart.png|chart]]\nB ![[_attachments/chart.png|chart]]",
    );
  });

  it("rewrites only the pasted span when a scope is given", () => {
    // The same URL already existed earlier in the note: a detached upgrade
    // must not rewrite text the paste never inserted.
    const existing = "![chart](https://cdn.claudeusercontent.com/chart.png)\n";
    const pasted = "pasted ![chart](https://cdn.claudeusercontent.com/chart.png)";
    const doc = existing + pasted;
    const scope = { from: existing.length, to: doc.length };

    expect(apply(doc, assetEmbedChanges(doc, path, scope))).toBe(
      existing + "pasted ![[_attachments/chart.png|chart]]",
    );
  });

  it("ignores image-like text inside a link target without a matching URL", () => {
    const doc = "![a](image.png) and [x](https://cdn.claudeusercontent.com/chart.png)";
    expect(assetEmbedChanges(doc, path)).toEqual([]);
  });
});
