import {
  createDirectTransport,
  type DirectPortLike,
  type HostAdapterLike,
} from "@workspace/platform";
import {
  answerDirectRequest,
  type DirectCoreSurface,
} from "@workspace/platform/direct-wire";
import { describe, expect, it } from "vitest";
import { EventBus } from "./EventBus";
import { MetadataClient } from "./MetadataClient";
import { DirectCallError, VaultClient } from "./VaultClient";

type Envelope =
  | { ok: true; value: unknown }
  | { ok: false; error: { code: string; message: string } };

/** In-process core surface answering direct-port frames in tests. */
class FakeSurface implements DirectCoreSurface {
  readonly coded: Array<[string, Record<string, unknown>]> = [];
  readonly binary: Array<[string, Record<string, unknown>]> = [];
  private readonly results = new Map<string, Envelope | unknown>();

  setResult(command: string, value: unknown): void {
    this.results.set(command, value);
  }

  setError(command: string, code: string, message: string): void {
    this.results.set(command, { ok: false, error: { code, message } });
  }

  async invokeCoded(
    command: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    this.coded.push([command, args]);
    const result = this.results.get(command);
    if (
      typeof result === "object" &&
      result !== null &&
      "ok" in result &&
      (result as Envelope).ok === false
    ) {
      return result;
    }
    return { ok: true, value: result };
  }

  async invokeBinary(
    command: string,
    args: Record<string, unknown>,
  ): Promise<Uint8Array> {
    this.binary.push([command, args]);
    return new Uint8Array([1, 2, 3]);
  }

  async invokeBytesCoded(): Promise<unknown> {
    return { ok: true, value: null };
  }

  callsTo(command: string): Array<[string, Record<string, unknown>]> {
    return this.coded.filter(([name]) => name === command);
  }
}

/** Port that answers through the real core-side direct frame handler. */
class LoopbackPort implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  constructor(private readonly surface: FakeSurface) {}

  postMessage(data: Uint8Array): void {
    void answerDirectRequest(data, this.surface, {
      binaryCommands: new Set(["get_vault_tree"]),
    }).then((reply) => this.onmessage?.({ data: reply }));
  }

  start(): void {}
}

class FakeHost implements HostAdapterLike {
  readonly calls: Array<[string, unknown]> = [];

  async request(
    endpoint: string,
    args?: Record<string, unknown>,
  ): Promise<unknown> {
    this.calls.push([endpoint, args]);
    return { success: true };
  }
}

function makeClients() {
  const surface = new FakeSurface();
  const host = new FakeHost();
  const transport = createDirectTransport({
    port: new LoopbackPort(surface),
    host,
  });
  const events = new EventBus();
  return {
    surface,
    host,
    events,
    vault: new VaultClient(transport, events),
    metadata: new MetadataClient(transport),
  };
}

const BUNDLE = {
  path: "notes/a.md",
  rev: "abc123",
  generation: 1,
  revision: 7,
  outline: { headings: ["Title"], blocks: ["^b1"] },
  headings: [{ text: "Title", level: 1, line: 1 }],
  frontmatter: { title: { type: "text", value: "A" } },
  backlinks: [
    {
      path: "notes/b.md",
      name: "b.md",
      mentions: [
        { line: 3, startColumn: 1, endColumn: 4, excerpt: "see [[a]]", matchText: null },
      ],
    },
  ],
};

describe("hub clients over the direct port", () => {
  it("pulls vault reads, tree bytes, and revision over the port", async () => {
    const { surface, vault } = makeClients();
    surface.setResult("read_file", "# Hello");
    surface.setResult("get_vault_revision", { generation: 2, revision: 9 });

    await expect(vault.readFile("notes/a.md")).resolves.toBe("# Hello");
    await expect(vault.getTreeBytes("name-asc")).resolves.toEqual(
      new Uint8Array([1, 2, 3]),
    );
    // Concurrent revision pulls share one in-flight call.
    const [first, second] = await Promise.all([
      vault.getRevision(),
      vault.getRevision(),
    ]);
    expect(first).toEqual({ generation: 2, revision: 9 });
    expect(second).toBe(first);
    expect(surface.callsTo("get_vault_revision")).toHaveLength(1);
    expect(surface.binary).toEqual([
      ["get_vault_tree", { sortOrder: "name-asc" }],
    ]);
    expect(surface.callsTo("read_file")).toEqual([
      ["read_file", { path: "notes/a.md" }],
    ]);
  });

  it("writes, renames, creates, and trashes over the port", async () => {
    const { surface, host, vault } = makeClients();
    surface.setResult("save_note", "notes/a.md");
    surface.setResult("rename_note", {
      path: "b.md",
      name: "b",
      updated_files: [],
    });
    surface.setResult("rename_path", {
      path: "folder",
      name: "folder",
      moved: [],
      updated_files: [],
    });
    surface.setResult("create_note", { path: "notes/New.md", name: "New" });
    surface.setResult("create_folder", { success: true });

    await expect(vault.writeFile("notes/a.md", "body")).resolves.toBe(
      "notes/a.md",
    );
    await expect(vault.renameNote("a.md", "b")).resolves.toEqual({
      path: "b.md",
      name: "b",
      updated_files: [],
    });
    await expect(vault.renamePath("folder", "folder2")).resolves.toEqual({
      path: "folder",
      name: "folder",
      moved: [],
      updated_files: [],
    });
    await expect(vault.createNote("New")).resolves.toEqual({
      path: "notes/New.md",
      name: "New",
    });
    await expect(vault.createFolder("Archive", "notes")).resolves.toEqual({
      success: true,
    });
    await expect(vault.trashPaths(["notes/a.md"])).resolves.toEqual({
      success: true,
    });

    expect(host.calls).toEqual([
      ["host_trash_paths", { paths: ["notes/a.md"] }],
    ]);
    expect(surface.callsTo("host_trash_paths")).toEqual([]);
    expect(surface.callsTo("create_note")).toEqual([
      ["create_note", { name: "New", parent: null }],
    ]);
  });

  it("resolves link targets through suggest over the port", async () => {
    const { surface, vault } = makeClients();
    surface.setResult("suggest", [
      { path: "notes/Active.md", name: "Active.md", kind: "note" },
    ]);

    await expect(vault.findLinkTarget("Active")).resolves.toEqual({
      type: "note",
      path: "notes/Active.md",
      name: "Active.md",
    });
    expect(surface.callsTo("suggest")).toEqual([
      ["suggest", { query: "Active", mode: "link", limit: 5 }],
    ]);
  });

  it("serves outline, headings, frontmatter, and backlinks from one bundle pull", async () => {
    const { surface, metadata } = makeClients();
    surface.setResult("get_metadata_bundle", BUNDLE);

    const [outline, headings, frontmatter, backlinks] = await Promise.all([
      metadata.getOutline("notes/a.md"),
      metadata.getHeadings("notes/a.md"),
      metadata.getFrontmatter("notes/a.md"),
      metadata.getBacklinks("notes/a.md"),
    ]);

    expect(outline).toEqual(BUNDLE.outline);
    expect(headings).toEqual(["Title"]);
    expect(frontmatter).toEqual(BUNDLE.frontmatter);
    expect(backlinks).toEqual(BUNDLE.backlinks);
    expect(surface.callsTo("get_metadata_bundle")).toEqual([
      ["get_metadata_bundle", { path: "notes/a.md" }],
    ]);
    expect(surface.callsTo("read_file")).toEqual([]);
    expect(surface.callsTo("get_backlinks")).toEqual([]);

    // After settle the flight clears, so the next pull re-reads.
    await metadata.getBundle("notes/a.md");
    expect(surface.callsTo("get_metadata_bundle")).toHaveLength(2);
  });

  it("pulls the remaining metadata endpoints with generated shapes", async () => {
    const { surface, metadata } = makeClients();
    surface.setResult("get_outgoing_links", [{ rawTarget: "b" }]);
    surface.setResult("get_unlinked_mentions", [{ path: "notes/b.md" }]);
    surface.setResult("get_outgoing_unlinked_mentions", [{ line: 1 }]);
    surface.setResult("get_unresolved_links", { b: { "notes/a.md": 1 } });
    surface.setResult("get_tag_counts", [{ tag: "x", count: 1, recursive: 2 }]);
    surface.setResult("get_tag_records", [{ key: "x", pinned: true }]);
    surface.setResult("get_tag_notes", ["notes/a.md"]);
    surface.setResult("get_tag_hygiene", { tags: 3, singletons: 1, untagged: 4 });
    surface.setResult("get_assets", [{ path: "img.png" }]);

    await expect(metadata.getOutgoingLinks("notes/a.md")).resolves.toEqual([
      { rawTarget: "b" },
    ]);
    await expect(metadata.getUnlinkedMentions("notes/a.md")).resolves.toEqual([
      { path: "notes/b.md" },
    ]);
    await expect(
      metadata.getOutgoingUnlinkedMentions("notes/a.md"),
    ).resolves.toEqual([{ line: 1 }]);
    await expect(metadata.getUnresolvedLinks()).resolves.toEqual({
      b: { "notes/a.md": 1 },
    });
    await expect(metadata.getTagCounts()).resolves.toEqual([
      { tag: "x", count: 1, recursive: 2 },
    ]);
    await expect(metadata.getTagRecords()).resolves.toEqual([
      { key: "x", pinned: true },
    ]);
    await expect(metadata.getTagNotes("x")).resolves.toEqual(["notes/a.md"]);
    await expect(metadata.getTagHygiene()).resolves.toEqual({
      tags: 3,
      singletons: 1,
      untagged: 4,
    });
    await expect(metadata.getAssets()).resolves.toEqual([{ path: "img.png" }]);
    expect(surface.callsTo("get_tag_notes")).toEqual([
      ["get_tag_notes", { tag: "x", include_descendants: true }],
    ]);
  });

  it("surfaces coded failures as DirectCallError, not strings", async () => {
    const { surface, vault, metadata } = makeClients();
    surface.setError("read_file", "not_found", "no such note");
    surface.setError("get_tag_counts", "io", "index unreadable");

    const read = vault.readFile("missing.md");
    await expect(read).rejects.toBeInstanceOf(DirectCallError);
    await expect(read).rejects.toMatchObject({ code: "not_found" });
    await expect(metadata.getTagCounts()).rejects.toMatchObject({
      code: "io",
      endpoint: "get_tag_counts",
    });
  });

  it("keeps the single indexing snapshot publishing settle epochs", () => {
    const { events, vault } = makeClients();
    const seen: number[] = [];
    vault.subscribeIndexing(() => {
      seen.push(vault.indexingSnapshot.settleEpoch);
    });

    events.emit("vault:indexing-progress", {
      total: 4,
      indexed: 2,
      percentage: 50,
      phase: "indexing",
    });
    expect(vault.indexingSnapshot.isIndexing).toBe(true);
    events.emit("vault:indexing-complete", { total: 4, duration_ms: 3 });
    expect(vault.indexingSnapshot.isIndexing).toBe(false);
    expect(vault.indexingSnapshot.settleEpoch).toBe(1);
    expect(seen).toContain(1);
    vault.dispose();
  });
});
