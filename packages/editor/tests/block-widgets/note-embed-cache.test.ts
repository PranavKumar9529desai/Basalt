import { describe, expect, it } from "vitest";
import type { BlockHost, BlockSource } from "../../src/block-widgets/contract";
import {
  clearNoteEmbedCache,
  invalidateNoteEmbedPath,
  NOTE_EMBED_CACHE_LIMIT,
  noteEmbedCacheKey,
  noteEmbedRevision,
  readNoteEmbedCache,
  writeNoteEmbedCache,
} from "../../src/block-widgets/note-embed-cache";
import { noteEmbedBlockSpec } from "../../src/block-widgets/note-embed-widget";

function embedSource(inner: string): BlockSource {
  const text = `[[${inner}]]`;
  return {
    text,
    content: text,
    prefix: "",
    body: text,
    info: `!${inner.split("|")[0]}`,
    from: 0,
    to: text.length,
    mode: "live",
    raw: false,
    revealed: false,
    write: (content) => content,
  };
}

function makeHost(overrides: Partial<BlockHost> = {}): BlockHost {
  return {
    sourcePath: () => "Host.md",
    findLinkTarget: (target) =>
      target.startsWith("Target")
        ? { path: "Target.md", type: "note" }
        : undefined,
    readNoteText: async () => "# Title\n\nBody",
    ...overrides,
  };
}

describe("note embed render cache", () => {
  it("derives a stable content revision that changes with the bytes", () => {
    expect(noteEmbedRevision("same text")).toBe(noteEmbedRevision("same text"));
    expect(noteEmbedRevision("same text")).not.toBe(
      noteEmbedRevision("same text "),
    );
    expect(noteEmbedRevision("")).not.toBe(noteEmbedRevision("x"));
  });

  it("keys distinctly by resolved path, subpath and revision without module-global retention", () => {
    const key = noteEmbedCacheKey("a.md", "H", "1:2");
    expect(key).not.toBe(noteEmbedCacheKey("a.md", "H", "1:3"));
    expect(key).not.toBe(noteEmbedCacheKey("a.md", "Other", "1:2"));
    expect(key).not.toBe(noteEmbedCacheKey("b.md", "H", "1:2"));

    writeNoteEmbedCache(key, "rendered");
    expect(readNoteEmbedCache(key)).toBeUndefined();
    invalidateNoteEmbedPath("a.md");
    clearNoteEmbedCache();
    expect(NOTE_EMBED_CACHE_LIMIT).toBeGreaterThan(0);
  });

  it("loads fresh content after an edit instead of hitting a module-global cache", async () => {
    let body = "# H\n\nfirst";
    const resolveSubpath = (text: string) => ({
      kind: "heading" as const,
      from: 0,
      to: text.length,
      label: "H",
      dedent: 0,
      marker: null,
      text,
    });
    const host = makeHost({
      readNoteText: async () => body,
      resolveSubpath,
    });
    const request = noteEmbedBlockSpec.fetch!(
      embedSource("Target#H"),
      host,
    )!;
    const signal = new AbortController().signal;

    const first = await request.load(signal);
    body = "# H\n\nsecond";
    const second = await request.load(signal);

    expect(first).not.toEqual(second);
    expect(second).toMatchObject({ text: "# H\n\nsecond" });
  });

  it("rejects a read that resolves after its consumer aborted", async () => {
    const { promise, resolve } = Promise.withResolvers<string | null>();
    const host = makeHost({ readNoteText: () => promise });
    const request = noteEmbedBlockSpec.fetch!(
      embedSource("Target"),
      host,
    )!;
    const abort = new AbortController();

    const load = request.load(abort.signal);
    abort.abort();
    resolve("late text");

    await expect(load).rejects.toMatchObject({ name: "AbortError" });
  });
});
