import { describe, expect, it } from "vitest";

import {
  BODY_CACHE_LIMIT,
  cacheDoc,
  evictLruDocs,
  HISTORY_RING_LIMIT,
  HOT_STATE_LIMIT,
  type DehydratedCaches,
  type DocCaches,
} from "./pruneCache";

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

function makeDehydrated(): DehydratedCaches<{ doc: string }, { doc: string }> {
  return {
    docs: new Map(),
    dirty: new Set(),
    ring: new Map(),
    bodies: new Map(),
  };
}

describe("lean state cache", () => {
  it("keeps at most three hot documents and dehydrates the rest into the ring", () => {
    const caches = makeDehydrated();
    for (const key of ["a.md", "b.md", "c.md", "d.md"]) {
      cacheDoc(caches, key, { doc: key }, "d.md", (s) => ({ doc: s.doc }));
    }
    expect(caches.docs.size).toBe(HOT_STATE_LIMIT);
    expect(caches.ring.get("a.md")).toEqual({ doc: "a.md" });
  });

  it("never dehydrates dirty documents while unsaved", () => {
    const caches = makeDehydrated();
    caches.dirty.add("a.md");
    for (const key of ["a.md", "b.md", "c.md", "d.md"]) {
      cacheDoc(caches, key, { doc: key }, "d.md", (s) => ({ doc: s.doc }));
    }
    expect(caches.docs.has("a.md")).toBe(true);
    expect(caches.ring.has("a.md")).toBe(false);
  });

  it("caps the body cache at 64 KB per entry and the ring at 20 entries", () => {
    const caches = makeDehydrated();
    for (let i = 0; i < HISTORY_RING_LIMIT + 5; i += 1) {
      const key = `${i}.md`;
      const body = i === 0 ? "x".repeat(BODY_CACHE_LIMIT + 1) : key;
      cacheDoc(caches, key, { doc: body }, "active.md", (s) =>
        s.doc.length <= BODY_CACHE_LIMIT ? { doc: s.doc } : null,
      );
    }
    expect(caches.ring.has("0.md")).toBe(false);
    expect(caches.ring.size).toBe(HISTORY_RING_LIMIT);
  });
});
