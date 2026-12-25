import { describe, expect, it, vi } from "vitest";
import {
  MarkdownDocumentLeases,
  type MarkdownDocumentSurface,
} from "./documentAdapter";
import type { NoteIO } from "./types";

function surfaceWithoutAuthority(): MarkdownDocumentSurface {
  return {
    io: {} as NoteIO,
    sharedAuthority: () => undefined,
    currentPath: () => null,
    appliedPath: () => null,
    liveView: () => null,
    cachedState: () => undefined,
    cachedText: () => undefined,
    cacheState: vi.fn(),
    setSavedText: vi.fn(),
    noteSaved: vi.fn(),
    projectDirty: vi.fn(),
    isDirty: () => false,
  };
}

describe("MarkdownDocumentLeases", () => {
  it("requires an injected DocumentAuthority instead of creating a private fallback", () => {
    const leases = new MarkdownDocumentLeases(surfaceWithoutAuthority(), "leaf");
    expect(() =>
      leases.acquire("notes/a.md", { doc: "body", rev: "r1" }),
    ).toThrow(/requires an injected DocumentAuthority/);
    expect(() => leases.rekey("notes/a.md", "notes/b.md")).toThrow(
      /requires an injected DocumentAuthority/,
    );
    leases.dispose();
  });
});
