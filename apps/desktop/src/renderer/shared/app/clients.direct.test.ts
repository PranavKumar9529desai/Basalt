import {
  createDirectTransport,
  expectSuccess,
  TransportCallError,
  type DirectPortLike,
  type HostAdapterLike,
} from "@workspace/platform";
import {
  answerDirectRequest,
  type DirectCoreSurface,
} from "@workspace/platform/direct-wire";
import { describe, expect, it } from "vitest";
import { createApp, type App } from "./index";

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

function makeApp(): {
  surface: FakeSurface;
  host: FakeHost;
  app: App;
} {
  const surface = new FakeSurface();
  const host = new FakeHost();
  const transport = createDirectTransport({
    port: new LoopbackPort(surface),
    host,
  });
  const app = createApp({
    directTransport: transport,
    focusTarget: null,
    visibilityTarget: null,
  });
  return { surface, host, app };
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

describe("hub endpoint tables over the direct port", () => {
  it("drives vault reads, tree bytes, and revision through app.endpoints", async () => {
    const { surface, app } = makeApp();
    surface.setResult("read_file", "# Hello");
    surface.setResult("get_vault_revision", { generation: 2, revision: 9 });

    await expect(
      app.endpoints.queries.read_file({ path: "notes/a.md" }).then(expectSuccess),
    ).resolves.toBe("# Hello");
    await expect(app.vault.getTreeBytes("name-asc")).resolves.toEqual(
      new Uint8Array([1, 2, 3]),
    );
    // Concurrent revision pulls share one in-flight call.
    const [first, second] = await Promise.all([
      app.vault.getRevision(),
      app.vault.getRevision(),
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
    app.dispose();
  });

  it("writes, renames, creates, and trashes through the endpoint tables", async () => {
    const { surface, host, app } = makeApp();
    const q = app.endpoints.queries;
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

    await expect(
      q.save_note({ path: "notes/a.md", content: "body" }).then(expectSuccess),
    ).resolves.toBe("notes/a.md");
    await expect(
      q.rename_note({ path: "a.md", new_name: "b" }).then(expectSuccess),
    ).resolves.toEqual({ path: "b.md", name: "b", updated_files: [] });
    await expect(
      q.rename_path({ path: "folder", new_name: "folder2" }).then(expectSuccess),
    ).resolves.toEqual({
      path: "folder",
      name: "folder",
      moved: [],
      updated_files: [],
    });
    await expect(
      q.create_note({ name: "New", parent: null }).then(expectSuccess),
    ).resolves.toEqual({ path: "notes/New.md", name: "New" });
    await expect(
      q.create_folder({ name: "Archive", parent: "notes" }).then(expectSuccess),
    ).resolves.toEqual({ success: true });
    await expect(
      app.endpoints.hostCommands
        .host_trash_paths({ paths: ["notes/a.md"] })
        .then(expectSuccess),
    ).resolves.toEqual({ success: true });

    expect(host.calls).toEqual([
      ["host_trash_paths", { paths: ["notes/a.md"] }],
    ]);
    expect(surface.callsTo("host_trash_paths")).toEqual([]);
    expect(surface.callsTo("create_note")).toEqual([
      ["create_note", { name: "New", parent: null }],
    ]);
    app.dispose();
  });

  it("serves backlinks from one bundle pull through the endpoint tables", async () => {
    const { surface, app } = makeApp();
    surface.setResult("get_metadata_bundle", BUNDLE);

    const bundle = await app.endpoints.queries
      .get_metadata_bundle({ path: "notes/a.md" })
      .then(expectSuccess);

    expect(bundle).toEqual(BUNDLE);
    expect(surface.callsTo("get_metadata_bundle")).toEqual([
      ["get_metadata_bundle", { path: "notes/a.md" }],
    ]);
    expect(surface.callsTo("read_file")).toEqual([]);
    expect(surface.callsTo("get_backlinks")).toEqual([]);
    app.dispose();
  });

  it("pulls the remaining metadata endpoints with generated shapes", async () => {
    const { surface, app } = makeApp();
    const q = app.endpoints.queries;
    surface.setResult("get_outgoing_links", [{ rawTarget: "b" }]);
    surface.setResult("get_unlinked_mentions", [{ path: "notes/b.md" }]);
    surface.setResult("get_outgoing_unlinked_mentions", [{ line: 1 }]);
    surface.setResult("get_tag_records", [{ key: "x", pinned: true }]);
    surface.setResult("get_tag_hygiene", { tags: 3, singletons: 1, untagged: 4 });

    await expect(
      q.get_outgoing_links({ path: "notes/a.md" }).then(expectSuccess),
    ).resolves.toEqual([{ rawTarget: "b" }]);
    await expect(
      q.get_unlinked_mentions({ path: "notes/a.md" }).then(expectSuccess),
    ).resolves.toEqual([{ path: "notes/b.md" }]);
    await expect(
      q.get_outgoing_unlinked_mentions({ path: "notes/a.md" }).then(expectSuccess),
    ).resolves.toEqual([{ line: 1 }]);
    await expect(q.get_tag_records().then(expectSuccess)).resolves.toEqual([
      { key: "x", pinned: true },
    ]);
    await expect(q.get_tag_hygiene().then(expectSuccess)).resolves.toEqual({
      tags: 3,
      singletons: 1,
      untagged: 4,
    });
    app.dispose();
  });

  it("surfaces coded failures as TransportCallError, not strings", async () => {
    const { surface, app } = makeApp();
    surface.setError("read_file", "io", "no such note");
    surface.setError("get_tag_records", "io", "index unreadable");

    const read = app.endpoints.queries
      .read_file({ path: "missing.md" })
      .then(expectSuccess);
    await expect(read).rejects.toBeInstanceOf(TransportCallError);
    await expect(read).rejects.toMatchObject({ code: "io" });
    await expect(
      app.endpoints.queries.get_tag_records().then(expectSuccess),
    ).rejects.toMatchObject({ code: "io", endpoint: "get_tag_records" });
    app.dispose();
  });

  it("keeps the single indexing snapshot publishing settle epochs", () => {
    const { app } = makeApp();
    const seen: number[] = [];
    app.vault.subscribeIndexing(() => {
      seen.push(app.vault.indexingSnapshot.settleEpoch);
    });

    app.events.emit("vault:indexing-progress", {
      total: 4,
      indexed: 2,
      percentage: 50,
      phase: "indexing",
    });
    expect(app.vault.indexingSnapshot.isIndexing).toBe(true);
    app.events.emit("vault:indexing-complete", { total: 4, duration_ms: 3 });
    expect(app.vault.indexingSnapshot.isIndexing).toBe(false);
    expect(app.vault.indexingSnapshot.settleEpoch).toBe(1);
    expect(seen).toContain(1);
    app.dispose();
  });
});
