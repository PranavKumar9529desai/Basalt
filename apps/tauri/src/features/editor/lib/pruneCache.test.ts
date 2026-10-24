import { describe, expect, it } from "vitest";

import { evictLruDocs, type DocCaches } from "./pruneCache";

function makeCaches(keys: string[], dirty: string[] = []): DocCaches<unknown> {
  const docs = new Map<string, unknown>();
  for (const key of keys) docs.set(key, { doc: key });
  return { docs, dirty: new Set(dirty) };
}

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
