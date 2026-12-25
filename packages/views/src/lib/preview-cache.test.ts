import { describe, expect, it, vi } from "vitest";
import {
  clearDocumentPreviewCache,
  getCachedDocumentPreview,
  getCachedParsedPreview,
  getDocumentPreviewRevision,
  loadDocumentPreview,
  setCachedParsedPreview,
  subscribeDocumentPreviewInvalidation,
} from "./preview-cache";
import type { ViewServices } from "../types/services";

function makeServices(
  vaultPath: string,
  readPreviewText: (path: string) => Promise<string>,
): ViewServices {
  return {
    vaultPath,
    readPreviewText,
  } as unknown as ViewServices;
}

describe("preview-cache (stateless Rust-backed reads)", () => {
  it("always pulls fresh content after edit, rename, and delete", async () => {
    const files = new Map<string, string>([["note.md", "v1 content"]]);
    const readPreviewText = vi.fn(async (path: string) => {
      const value = files.get(path);
      if (value === undefined) throw new Error("ENOENT");
      return value;
    });
    const services = makeServices("/vault-a", readPreviewText);

    const first = await loadDocumentPreview({
      path: "note.md",
      version: "1",
      services,
    });
    expect(first.rawContent).toBe("v1 content");

    // Edit at the same path and version string still fetches fresh bytes.
    files.set("note.md", "v2 edited");
    const edited = await loadDocumentPreview({
      path: "note.md",
      version: "1",
      services,
    });
    expect(edited.rawContent).toBe("v2 edited");

    // Rename moves bytes to a new path; old path reads as missing/empty.
    files.delete("note.md");
    files.set("renamed.md", "v2 edited");
    const deletedOld = await loadDocumentPreview({
      path: "note.md",
      version: "1",
      services,
    });
    expect(deletedOld.isEmpty).toBe(true);
    expect(deletedOld.rawContent).toBe("");

    const renamed = await loadDocumentPreview({
      path: "renamed.md",
      version: "1",
      services,
    });
    expect(renamed.rawContent).toBe("v2 edited");
    expect(readPreviewText).toHaveBeenCalledTimes(4);
  });

  it("does not leak cached preview content across vaults", async () => {
    const vaultA = makeServices("/vault-a", async () => "from vault A");
    const vaultB = makeServices("/vault-b", async () => "from vault B");

    const fromA = await loadDocumentPreview({
      path: "shared.md",
      version: "1",
      services: vaultA,
    });
    const fromB = await loadDocumentPreview({
      path: "shared.md",
      version: "1",
      services: vaultB,
    });

    expect(fromA.rawContent).toBe("from vault A");
    expect(fromB.rawContent).toBe("from vault B");
    expect(getCachedDocumentPreview("shared.md\u00001")).toBeUndefined();
    expect(getDocumentPreviewRevision("shared.md")).toBe("0:0");
  });

  it("does not retain parsed previews or global invalidation listeners", () => {
    setCachedParsedPreview("k", { parsed: true });
    expect(getCachedParsedPreview("k")).toBeUndefined();

    const listener = vi.fn();
    const unsub = subscribeDocumentPreviewInvalidation(listener);
    clearDocumentPreviewCache();
    expect(listener).not.toHaveBeenCalled();
    expect(() => unsub()).not.toThrow();
  });
});
