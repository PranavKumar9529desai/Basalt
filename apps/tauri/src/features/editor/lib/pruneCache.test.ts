import { describe, expect, it, vi } from "vitest";

import { pruneClosedDocs, evictLruDocs, type DocCaches } from "./pruneCache";

function makeCaches(keys: string[], dirty: string[] = []): DocCaches<unknown> {
  const docs = new Map<string, unknown>();
  for (const key of keys) docs.set(key, { doc: key });
  return { docs, dirty: new Set(dirty) };
}

describe("pruneClosedDocs", () => {
  it("drops documents no open tab names", () => {
    const caches = makeCaches(["a.md", "b.md"]);
    pruneClosedDocs(caches, new Set(["b.md"]), vi.fn());
    expect([...caches.docs.keys()]).toEqual(["b.md"]);
  });

  it("keeps every open document, whether or not it is rendered", () => {
    const caches = makeCaches(["a.md", "b.md", "c.md"]);
    pruneClosedDocs(caches, new Set(["a.md", "c.md"]), vi.fn());
    expect([...caches.docs.keys()]).toEqual(["a.md", "c.md"]);
  });

  it("flushes a dirty closed document before dropping it", () => {
    const caches = makeCaches(["a.md", "b.md"], ["a.md"]);
    const saveDoc = vi.fn();
    pruneClosedDocs(caches, new Set(["b.md"]), saveDoc);
    expect(saveDoc).toHaveBeenCalledWith("a.md");
    expect(caches.docs.has("a.md")).toBe(false);
    expect(caches.dirty.has("a.md")).toBe(false);
  });

  it("does not flush clean closed documents", () => {
    const caches = makeCaches(["a.md"]);
    const saveDoc = vi.fn();
    pruneClosedDocs(caches, new Set(), saveDoc);
    expect(saveDoc).not.toHaveBeenCalled();
  });

  it("never touches an open dirty document", () => {
    const caches = makeCaches(["a.md"], ["a.md"]);
    const saveDoc = vi.fn();
    pruneClosedDocs(caches, new Set(["a.md"]), saveDoc);
    expect(saveDoc).not.toHaveBeenCalled();
    expect(caches.docs.has("a.md")).toBe(true);
  });
});

describe("evictLruDocs", () => {
  it("keeps the cache under the cap by dropping the oldest clean documents", () => {
    const caches = makeCaches(["a.md", "b.md", "c.md", "d.md"]);
    evictLruDocs(caches, "d.md", 2);
    expect([...caches.docs.keys()]).toEqual(["c.md", "d.md"]);
  });

  it("never evicts the rendered document", () => {
    const caches = makeCaches(["a.md", "b.md", "c.md"]);
    evictLruDocs(caches, "a.md", 1);
    expect(caches.docs.has("a.md")).toBe(true);
  });

  it("never evicts a dirty document — its edits would be stranded", () => {
    const caches = makeCaches(["a.md", "b.md", "c.md"], ["a.md"]);
    evictLruDocs(caches, "c.md", 1);
    expect(caches.docs.has("a.md")).toBe(true);
    expect(caches.docs.has("c.md")).toBe(true);
    expect(caches.docs.has("b.md")).toBe(false);
  });

  it("is a no-op at or under the cap", () => {
    const caches = makeCaches(["a.md", "b.md"]);
    evictLruDocs(caches, "a.md", 2);
    expect(caches.docs.size).toBe(2);
  });
});
