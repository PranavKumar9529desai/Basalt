import { beforeEach, describe, expect, it, vi } from "vitest";

const queryMocks = vi.hoisted(() => ({
  open_note: vi.fn(),
  open_note_bundle: vi.fn(),
  save_note: vi.fn(),
  save_note_with_rev: vi.fn(),
  save_conflict_copy: vi.fn(),
  normalize_paste: vi.fn(),
}));

const materializePasteAssetsMock = vi.hoisted(() => vi.fn().mockResolvedValue([]));

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    materializePasteAssets: materializePasteAssetsMock,
    queries: {
      ...actual.queries,
      ...queryMocks,
    },
  };
});

import type { AssetEmbedChange } from "./noteIO";
import {
  assetEmbedChanges,
  createNoteIO,
  invalidateNoteCache,
  readNoteWithRev,
  replaceIslandSentinels,
} from "./noteIO";

/** Left-to-right application, so assertions compare document text, not offsets. */
function apply(doc: string, changes: AssetEmbedChange[]): string {
  return changes
    .slice()
    .sort((a, b) => b.from - a.from)
    .reduce((text, change) => text.slice(0, change.from) + change.insert + text.slice(change.to), doc);
}

describe("replaceIslandSentinels", () => {
  it("swaps sentinels for embeds in document order", () => {
    const markdown = "Intro\n\n\u{E001}0\u{E001}\n\nMid\n\n\u{E001}1\u{E001}";
    expect(
      replaceIslandSentinels(markdown, ["a.html", "b.html"]).text,
    ).toBe("Intro\n\n![[a.html]]\n\nMid\n\n![[b.html]]");
  });

  it("drops a failed island and keeps the prose", () => {
    const markdown = "Before\n\n\u{E001}0\u{E001}\n\nAfter";
    const result = replaceIslandSentinels(markdown, [null]);

    expect(result.text).toBe("Before\n\n\n\nAfter");
    expect(result.failed).toBe(1);
  });

  it("leaves text without a sentinel untouched", () => {
    const plain = "No islands here.";
    const result = replaceIslandSentinels(plain, []);
    expect(result).toEqual({ text: plain, failed: 0 });
  });
});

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

describe("noteIO CAS wrappers", () => {
  beforeEach(() => {
    invalidateNoteCache();
    vi.clearAllMocks();
  });

  it("reads note with rev via open_note_bundle and skips view:// tabs", async () => {
    queryMocks.open_note_bundle.mockResolvedValue({
      ok: true,
      value: { content: "hello", rev: "abc", viewState: null },
    });

    await expect(readNoteWithRev("view://graph")).resolves.toEqual({
      content: "",
      rev: "",
    });
    expect(queryMocks.open_note_bundle).not.toHaveBeenCalled();

    await expect(readNoteWithRev("notes/a.md")).resolves.toEqual({
      content: "hello",
      rev: "abc",
    });
    expect(queryMocks.open_note_bundle).toHaveBeenCalledWith({ path: "notes/a.md" });
  });

  it("invalidates reads only after the write resolves, never pairing stale content with the fresh rev", async () => {
    const io = createNoteIO({ setStatus: vi.fn(), setSaveStatus: vi.fn() });

    // First read flight: stays pending across the write.
    const stale = Promise.withResolvers<{
      ok: true;
      value: { content: string; rev: string; viewState: null };
    }>();
    queryMocks.open_note_bundle
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValue({
        ok: true,
        value: { content: "v2", rev: "rev-2", viewState: null },
      });

    const saveDone = Promise.withResolvers<{
      ok: true;
      value: { content: string; rev: string };
    }>();
    queryMocks.save_note_with_rev.mockReturnValue(saveDone.promise);

    const earlyRead = readNoteWithRev("notes/a.md");
    const saving = io.saveFileWithRev!("notes/a.md", "v2", {
      expectedRev: "rev-1",
    });

    // While the write is still in flight there has been no invalidation
    // yet: a second read joins the same single flight (one bundle call).
    const midWriteRead = readNoteWithRev("notes/a.md");
    expect(queryMocks.open_note_bundle).toHaveBeenCalledTimes(1);

    // The write resolves (committing rev-2) and only THEN invalidates.
    saveDone.resolve({ ok: true, value: { content: "v2", rev: "rev-2" } });
    await saving;

    // A reconcile read now does not join the pre-write flight: it issues a
    // fresh bundle read and pairs v2 content with rev-2.
    await expect(readNoteWithRev("notes/a.md")).resolves.toEqual({
      content: "v2",
      rev: "rev-2",
    });
    expect(queryMocks.open_note_bundle).toHaveBeenCalledTimes(2);

    // When the stale flight finally settles with v1/rev-1, neither of its
    // original callers may ever see that pairing: both loop onto fresh
    // post-write content instead.
    stale.resolve({
      ok: true,
      value: { content: "v1", rev: "rev-1", viewState: null },
    });
    await expect(earlyRead).resolves.toEqual({ content: "v2", rev: "rev-2" });
    await expect(midWriteRead).resolves.toEqual({
      content: "v2",
      rev: "rev-2",
    });
  });

  it("passes expected_rev and force to save_note_with_rev and refreshes tree on saveConflictCopy", async () => {
    const refreshTree = vi.fn().mockResolvedValue(undefined);
    const io = createNoteIO({
      setStatus: vi.fn(),
      setSaveStatus: vi.fn(),
      refreshTree,
    });
    queryMocks.save_note_with_rev.mockResolvedValue({
      ok: true,
      value: { content: "updated", rev: "rev-2" },
    });
    queryMocks.save_conflict_copy.mockResolvedValue({
      ok: true,
      value: { path: "notes/a conflict.md", name: "a conflict.md", rev: "rev-copy" },
    });

    const saved = await io.saveFileWithRev!("notes/a.md", "updated", {
      expectedRev: "rev-1",
      force: true,
    });
    expect(saved).toEqual({ content: "updated", rev: "rev-2" });
    expect(queryMocks.save_note_with_rev).toHaveBeenCalledWith({
      path: "notes/a.md",
      content: "updated",
      expected_rev: "rev-1",
      force: true,
    });

    const copy = await io.saveConflictCopy!("notes/a.md", "draft");
    expect(copy).toEqual({
      path: "notes/a conflict.md",
      name: "a conflict.md",
      rev: "rev-copy",
    });
    expect(queryMocks.save_conflict_copy).toHaveBeenCalledWith({
      path: "notes/a.md",
      content: "draft",
    });
    expect(refreshTree).toHaveBeenCalledTimes(1);
  });
});

describe("noteIO pasteMediaFetch policy gating (#294)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryMocks.normalize_paste.mockResolvedValue({
      ok: true,
      value: {
        markdown: "![img](https://example.com/a.png)",
        lane: "markdown",
        warnings: [],
        assets: [{ url: "https://example.com/a.png", alt: "img" }],
        islands: [],
        artifact: null,
      },
    });
  });

  it.each([
    { policy: "all" as const, expectedCalls: 1 },
    { policy: "ai-only" as const, expectedCalls: 1 },
    { policy: "off" as const, expectedCalls: 0 },
    { policy: true as unknown as "all", expectedCalls: 1 },
    { policy: false as unknown as "off", expectedCalls: 0 },
  ])(
    "gates materializePasteAssets for pasteMediaFetch=$policy",
    async ({ policy, expectedCalls }) => {
      const io = createNoteIO({
        setStatus: vi.fn(),
        setSaveStatus: vi.fn(),
        getPastePolicy: () => ({ pasteMediaFetch: policy }),
      });

      await io.onPasteHtml!("<img src='https://example.com/a.png'>", null, "");
      expect(materializePasteAssetsMock).toHaveBeenCalledTimes(expectedCalls);
    },
  );
});
