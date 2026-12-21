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

  it("keys by resolved path, subpath and revision", () => {
    clearNoteEmbedCache();
    const key = noteEmbedCacheKey("a.md", "H", "1:2");
    writeNoteEmbedCache(key, "rendered");
    expect(readNoteEmbedCache(key)).toBe("rendered");
    expect(readNoteEmbedCache(noteEmbedCacheKey("a.md", "H", "1:3"))).toBeUndefined();
    expect(readNoteEmbedCache(noteEmbedCacheKey("a.md", "Other", "1:2"))).toBeUndefined();
    expect(readNoteEmbedCache(noteEmbedCacheKey("b.md", "H", "1:2"))).toBeUndefined();
  });

  it("drops every revision and section of one path on rename/delete", () => {
    clearNoteEmbedCache();
    const first = noteEmbedCacheKey("a.md", "", "1:1");
    const second = noteEmbedCacheKey("a.md", "H", "2:2");
    const other = noteEmbedCacheKey("b.md", "", "1:1");
    writeNoteEmbedCache(first, 1);
    writeNoteEmbedCache(second, 2);
    writeNoteEmbedCache(other, 3);

    invalidateNoteEmbedPath("a.md");

    expect(readNoteEmbedCache(first)).toBeUndefined();
    expect(readNoteEmbedCache(second)).toBeUndefined();
    expect(readNoteEmbedCache(other)).toBe(3);
  });

  it("evicts the least-recently-used render at the bound", () => {
    clearNoteEmbedCache();
    for (let index = 0; index < NOTE_EMBED_CACHE_LIMIT; index += 1) {
      writeNoteEmbedCache(`k${index}`, index);
    }
    // Promote the oldest so the second entry becomes the eviction victim.
    expect(readNoteEmbedCache("k0")).toBe(0);
    writeNoteEmbedCache("overflow", -1);

    expect(readNoteEmbedCache("k1")).toBeUndefined();
    expect(readNoteEmbedCache("k0")).toBe(0);
    expect(readNoteEmbedCache("overflow")).toBe(-1);
  });

  it("reuses a rendered section for the same path and revision", async () => {
    clearNoteEmbedCache();
    const resolveSubpath = () => ({
      kind: "heading" as const,
      from: 0,
      to: 4,
      label: "H",
      dedent: 0,
      marker: null,
      text: "# H\n\nbody",
    });
    const host = makeHost({ resolveSubpath });
    const request = noteEmbedBlockSpec.fetch!(
      embedSource("Target#H"),
      host,
    )!;
    const signal = new AbortController().signal;

    const first = await request.load(signal);
    const second = await request.load(signal);

    expect(second).toEqual(first);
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
