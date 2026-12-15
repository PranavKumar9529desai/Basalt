import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type App, type CoreTransport } from "./index";
import { MetadataClient } from "./MetadataClient";
import { createFakeTransport, type FakeTransport } from "./testing";

// Compile-time contract checks for CoreTransport (enforced by tsc --noEmit).
function _assertCoreTransportContract(t: CoreTransport): void {
  // @ts-expect-error unknown query endpoint
  void t.query("not_a_real_endpoint");
  // @ts-expect-error create_note requires { name, parent }, not { path }
  void t.query("create_note", { path: "bad.md" });
  // @ts-expect-error set_setting requires { key, value }
  void t.query("set_setting", { wrong: 123 });
  // @ts-expect-error get_vault_tree expects a valid sort order string
  void t.bulk("get_vault_tree", { sortOrder: 123 });
  // @ts-expect-error host_trash_paths requires { paths }
  void t.host("host_trash_paths", { wrong: true });
}
void _assertCoreTransportContract;

describe("App clients", () => {
  let transport: FakeTransport;
  let app: App;

  beforeEach(() => {
    transport = createFakeTransport();
    app = createApp({
      transport,
      focusTarget: null,
      visibilityTarget: null,
      initialSettings: { theme: "dark" },
      collectOutline: (text) => ({
        headings: text
          .split("\n")
          .filter((line) => line.startsWith("#"))
          .map((line) => line.replace(/^#+ /, "")),
        blocks: [],
      }),
      parseFrontmatter: (text) =>
        text.includes("title:") ? { entries: [{ key: "title" }] } : null,
    });
  });

  afterEach(() => {
    app.dispose();
  });

  it("pulls vault reads, tree bytes, and revision through the transport", async () => {
    transport.setResult("read_file", "# Hello");
    transport.setResult("get_vault_tree", new Uint8Array([1, 2]));
    transport.setResult("get_vault_revision", { generation: 2, revision: 9 });

    await expect(app.vault.readFile("notes/a.md")).resolves.toBe("# Hello");
    await expect(app.vault.getTreeBytes("name-asc")).resolves.toEqual(
      new Uint8Array([1, 2]),
    );
    await expect(app.vault.getRevision()).resolves.toEqual({
      generation: 2,
      revision: 9,
    });
    expect(transport.calls).toEqual([
      { kind: "query", endpoint: "read_file", args: { path: "notes/a.md" } },
      {
        kind: "bulk",
        endpoint: "get_vault_tree",
        args: { sortOrder: "name-asc" },
      },
      { kind: "query", endpoint: "get_vault_revision", args: undefined },
    ]);
  });

  it("writes, renames, and trashes through the transport", async () => {
    transport.setResult("save_note", "notes/a.md");
    transport.setResult("rename_note", {
      path: "b.md",
      name: "b",
      updated_files: [],
    });
    transport.setResult("rename_path", {
      path: "folder",
      name: "folder",
      moved: [],
      updated_files: [],
    });
    transport.setResult("host_trash_paths", { success: true });

    await expect(app.vault.writeFile("notes/a.md", "body")).resolves.toBe(
      "notes/a.md",
    );
    await expect(app.vault.renameNote("a.md", "b")).resolves.toEqual({
      path: "b.md",
      name: "b",
      updated_files: [],
    });
    await expect(
      app.vault.renamePath("folder", "folder2"),
    ).resolves.toBeDefined();
    await expect(app.vault.trashPaths(["notes/a.md"])).resolves.toEqual({
      success: true,
    });
    expect(transport.calls.map((call) => [call.kind, call.endpoint])).toEqual([
      ["query", "save_note"],
      ["query", "rename_note"],
      ["query", "rename_path"],
      ["host", "host_trash_paths"],
    ]);
    expect(transport.callsTo("rename_note")[0]?.args).toEqual({
      path: "a.md",
      new_name: "b",
    });
    expect(transport.callsTo("host_trash_paths")[0]?.args).toEqual({
      paths: ["notes/a.md"],
    });
  });

  it("creates notes and folders with the CreateEntryArgs shape", async () => {
    transport.setResult("create_note", { path: "notes/New.md", name: "New" });
    transport.setResult("create_folder", { success: true });

    await expect(app.vault.createNote("New")).resolves.toEqual({
      path: "notes/New.md",
      name: "New",
    });
    await expect(app.vault.createNote("Child", "notes")).resolves.toBeDefined();
    await expect(app.vault.createFolder("Archive", "notes")).resolves.toEqual({
      success: true,
    });
    await expect(app.vault.createFolder("Root Folder")).resolves.toEqual({
      success: true,
    });

    expect(transport.callsTo("create_note").map((call) => call.args)).toEqual([
      { name: "New", parent: null },
      { name: "Child", parent: "notes" },
    ]);
    expect(
      transport.callsTo("create_folder").map((call) => call.args),
    ).toEqual([
      { name: "Archive", parent: "notes" },
      { name: "Root Folder", parent: null },
    ]);
  });

  it("tracks file paths incrementally from vault change batches", () => {
    const change = (
      path: string,
      kind: string,
      oldPath: string | null = null,
    ) => ({
      path,
      oldPath,
      kind,
      mtime: null,
      tagsChanged: false,
      linksChanged: false,
      assetsChanged: false,
      structural: kind !== "modified",
    });
    const batch = (revision: number, changes: unknown[], truncated = false) =>
      ({
        generation: 1,
        revision,
        origin: "external",
        changes,
        truncated,
        needsTreeRefresh: true,
        needsLinkRefresh: false,
        needsAssetsRefresh: false,
      }) as const;

    transport.emit(
      "vault://batch-file-changed",
      batch(1, [
        change("notes/a.md", "created"),
        change("assets/logo.png", "created"),
        change("notes/b.canvas", "created"),
      ]),
    );
    expect(app.vault.listFilePaths()).toEqual([
      "notes/a.md",
      "assets/logo.png",
      "notes/b.canvas",
    ]);
    expect(app.vault.getMarkdownFiles()).toEqual(["notes/a.md"]);

    transport.emit(
      "vault://batch-file-changed",
      batch(2, [
        change("notes/a2.md", "modified", "notes/a.md"),
        change("assets/logo.png", "removed"),
      ]),
    );
    expect(app.vault.listFilePaths()).toEqual(["notes/b.canvas", "notes/a2.md"]);
    expect(app.vault.getMarkdownFiles()).toEqual(["notes/a2.md"]);

    app.resetIngressEpoch("vault-switch");
    expect(app.vault.listFilePaths()).toEqual([]);
    expect(app.vault.getMarkdownFiles()).toEqual([]);

    transport.emit(
      "vault://batch-file-changed",
      batch(1, [change("notes/c.md", "created")]),
    );
    expect(app.vault.listFilePaths()).toEqual(["notes/c.md"]);

    // A truncated batch clears the sets instead of patching from a capped list.
    transport.emit(
      "vault://batch-file-changed",
      batch(2, [change("notes/d.md", "created")], true),
    );
    expect(app.vault.listFilePaths()).toEqual([]);
    expect(app.vault.getMarkdownFiles()).toEqual([]);
  });

  it("resolves link targets through the core suggest ranking", async () => {
    transport.setResult("suggest", [
      { path: "notes/Active.md", name: "Active.md", kind: "note" },
    ]);

    await expect(app.vault.findLinkTarget("Active")).resolves.toEqual({
      type: "note",
      path: "notes/Active.md",
      name: "Active.md",
    });
    expect(transport.callsTo("suggest")[0]?.args).toEqual({
      query: "Active",
      mode: "link",
      limit: 5,
    });

    transport.setResult("suggest", []);
    await expect(app.vault.findLinkTarget("Missing")).resolves.toBeUndefined();
  });

  it("exposes session and indexing state tracked from app.events", () => {
    expect(app.vault.vaultPath).toBeNull();
    expect(app.vault.vaultName).toBeNull();
    expect(app.vault.bootReady).toBe(false);
    expect(app.vault.isIndexing).toBe(false);
    expect(app.vault.indexingProgress).toBeNull();

    app.vault.setSessionInfo({
      vaultPath: "/vaults/My Vault",
      bootReady: true,
    });
    expect(app.vault.vaultPath).toBe("/vaults/My Vault");
    expect(app.vault.vaultName).toBe("My Vault");
    expect(app.vault.bootReady).toBe(true);
    expect(app.vault.sessionInfo).toEqual({
      vaultPath: "/vaults/My Vault",
      vaultName: "My Vault",
      bootReady: true,
    });

    transport.emit("vault://indexing-progress", {
      total: 10,
      indexed: 4,
      percentage: 40,
      phase: "indexing",
    });
    expect(app.vault.isIndexing).toBe(true);
    expect(app.vault.indexingProgress).toEqual({
      total: 10,
      indexed: 4,
      percentage: 40,
      phase: "indexing",
    });

    transport.emit("vault://indexing-progress", {
      total: 10,
      indexed: 10,
      percentage: 100,
      phase: "indexing",
    });
    expect(app.vault.isIndexing).toBe(false);

    transport.emit("vault://indexing-progress", {
      total: 2,
      indexed: 1,
      percentage: 50,
      phase: "indexing",
    });
    expect(app.vault.isIndexing).toBe(true);
    transport.emit("vault://indexing-complete", { total: 2, duration_ms: 5 });
    expect(app.vault.isIndexing).toBe(false);
    expect(app.vault.indexingProgress).toEqual({
      total: 2,
      indexed: 2,
      percentage: 100,
      phase: "indexing",
    });

    transport.emit("vault://indexing-progress", {
      total: 3,
      indexed: 1,
      percentage: 33,
      phase: "indexing",
    });
    app.resetIngressEpoch("generation-advanced");
    expect(app.vault.isIndexing).toBe(false);
    expect(app.vault.indexingProgress).toBeNull();
    // An epoch reset keeps the session identity and readiness.
    expect(app.vault.vaultPath).toBe("/vaults/My Vault");
    expect(app.vault.bootReady).toBe(true);

    app.vault.setSessionInfo({ bootReady: false });
    transport.emit("vault::stage", { generation: 1, stage: "ready" });
    expect(app.vault.bootReady).toBe(true);

    app.vault.setSessionInfo({ vaultPath: "/vaults/Other" });
    expect(app.vault.vaultName).toBe("Other");
    app.vault.setSessionInfo({ vaultPath: null, bootReady: false });
    expect(app.vault.vaultPath).toBeNull();
    expect(app.vault.vaultName).toBeNull();
    expect(app.vault.sessionInfo).toEqual({
      vaultPath: null,
      vaultName: null,
      bootReady: false,
    });
  });

  it("publishes one indexing snapshot with stable identity and settle epochs", () => {
    const seen: number[] = [];
    const off = app.vault.subscribeIndexing(() => {
      seen.push(app.vault.indexingSnapshot.settleEpoch);
    });
    const idle = app.vault.indexingSnapshot;
    expect(idle).toEqual({ isIndexing: false, progress: null, settleEpoch: 0 });
    // Identity is stable while nothing publishes (useSyncExternalStore).
    expect(app.vault.indexingSnapshot).toBe(idle);

    transport.emit("vault://indexing-progress", {
      total: 4,
      indexed: 2,
      percentage: 50,
      phase: "indexing",
    });
    expect(app.vault.indexingSnapshot).not.toBe(idle);
    expect(app.vault.indexingSnapshot.isIndexing).toBe(true);
    expect(app.vault.indexingSnapshot.progress).toEqual({
      total: 4,
      indexed: 2,
      percentage: 50,
      phase: "indexing",
    });

    transport.emit("vault://indexing-complete", { total: 4, duration_ms: 3 });
    expect(app.vault.indexingSnapshot.settleEpoch).toBe(1);
    // Duplicate completion without a new run does not re-settle.
    transport.emit("vault://indexing-complete", { total: 4, duration_ms: 3 });
    expect(app.vault.indexingSnapshot.settleEpoch).toBe(1);

    off();
    transport.emit("vault://indexing-progress", {
      total: 2,
      indexed: 1,
      percentage: 50,
      phase: "indexing",
    });
    transport.emit("vault://indexing-complete", { total: 2, duration_ms: 1 });
    expect(app.vault.indexingSnapshot.settleEpoch).toBe(2);
    // The unsubscribed listener saw only progress publications up to `off`.
    expect(seen).not.toContain(2);
  });

  it("pulls metadata through the transport and injected parsers", async () => {
    transport.setResult("get_backlinks", [{ path: "notes/b.md" }]);
    transport.setResult("get_outgoing_links", [{ rawTarget: "b" }]);
    transport.setResult("get_tag_counts", [{ tag: "x", count: 1 }]);
    transport.setResult("get_tag_notes", ["notes/a.md"]);
    transport.setResult("get_assets", [{ path: "img.png" }]);
    transport.setResult("read_file", "# Title\n## Section\nbody");

    await expect(app.metadata.getBacklinks("notes/a.md")).resolves.toEqual([
      { path: "notes/b.md" },
    ]);
    await expect(app.metadata.getOutgoingLinks("notes/a.md")).resolves.toEqual([
      { rawTarget: "b" },
    ]);
    await expect(app.metadata.getTagCounts()).resolves.toEqual([
      { tag: "x", count: 1 },
    ]);
    await expect(app.metadata.getTagNotes("x")).resolves.toEqual([
      "notes/a.md",
    ]);
    await expect(app.metadata.getAssets()).resolves.toEqual([
      { path: "img.png" },
    ]);
    await expect(app.metadata.getHeadings("notes/a.md")).resolves.toEqual([
      "Title",
      "Section",
    ]);
    expect(transport.callsTo("get_tag_notes")[0]?.args).toEqual({
      tag: "x",
      include_descendants: true,
    });
  });

  it("parses frontmatter with the injected parser and fails loudly without one", async () => {
    transport.setResult("read_file", "---\ntitle: Hi\n---\nbody");

    await expect(app.metadata.getProperties("notes/a.md")).resolves.toEqual({
      entries: [{ key: "title" }],
    });

    const bare = new MetadataClient(transport);
    await expect(bare.getOutline("notes/a.md")).rejects.toThrow(
      /no outline collector/,
    );
    await expect(bare.getFrontmatter("notes/a.md")).rejects.toThrow(
      /no frontmatter parser/,
    );
  });

  it("applies settings optimistically, then rolls back when the persist lands as a failure", async () => {
    const seen: unknown[] = [];
    app.events.on("settings:changed", (payload) => seen.push(payload));

    await app.settings.set("theme", "light");

    expect(app.settings.get("theme")).toBe("light");
    expect(seen).toEqual([{ key: "theme", value: "light" }]);
    expect(transport.callsTo("set_setting")[0]?.args).toEqual({
      key: "theme",
      value: "light",
    });

    // The optimistic value and its event are visible before the round trip
    // settles; a rejected persist restores the prior value and re-emits.
    const gate = Promise.withResolvers<unknown>();
    transport.setResult("set_setting", () => gate.promise);
    const pending = app.settings.set("theme", "solarized");
    expect(app.settings.get("theme")).toBe("solarized");
    expect(seen).toEqual([
      { key: "theme", value: "light" },
      { key: "theme", value: "solarized" },
    ]);

    gate.reject(new Error("persist failed"));
    await expect(pending).rejects.toThrow("persist failed");
    expect(app.settings.get("theme")).toBe("light");
    expect(seen).toEqual([
      { key: "theme", value: "light" },
      { key: "theme", value: "solarized" },
      { key: "theme", value: "light" },
    ]);
  });

  it("refreshes from local values without a boot query; applyAll applies a boot payload", async () => {
    await expect(app.settings.refresh()).resolves.toEqual({ theme: "dark" });
    expect(transport.callsTo("boot")).toHaveLength(0);

    app.settings.applyAll({ theme: "light", fileSortOrder: "name-desc" });

    await expect(app.settings.refresh()).resolves.toEqual({
      theme: "light",
      fileSortOrder: "name-desc",
    });
    expect(app.settings.get("theme")).toBe("light");
    expect(transport.callsTo("boot")).toHaveLength(0);
    expect(transport.callsTo("set_setting")).toHaveLength(0);
  });

  it("facades plugin host endpoints", async () => {
    transport.setResult("list_plugins", [{ id: "p1" }]);
    transport.setResult("set_plugin_enabled", [{ id: "p1", status: "off" }]);

    await expect(app.plugins.list()).resolves.toEqual([{ id: "p1" }]);
    await expect(app.plugins.setEnabled("p1", false)).resolves.toEqual([
      { id: "p1", status: "off" },
    ]);
    await app.plugins.runCommand("p1:hello");
    await app.plugins.dispatchEvent("ready", "{}");

    expect(transport.calls.map((call) => call.endpoint)).toEqual([
      "list_plugins",
      "set_plugin_enabled",
      "run_plugin_command",
      "dispatch_plugin_event",
    ]);
    expect(transport.callsTo("run_plugin_command")[0]?.args).toEqual({
      command_id: "p1:hello",
    });
  });

  it("registers, executes, and unregisters commands", async () => {
    const ran: unknown[] = [];
    const handle = app.commands.register({
      id: "app:echo",
      name: "Echo",
      handler: (...args: unknown[]) => {
        ran.push(args);
        return "done";
      },
    });
    app.commands.register("app:hidden", () => {
      ran.push("hidden");
    });
    app.commands.unregister("app:hidden");

    await expect(app.commands.execute("app:echo", 1, 2)).resolves.toBe("done");
    await expect(app.commands.execute("app:hidden")).resolves.toBeUndefined();
    await expect(app.commands.execute("app:missing")).resolves.toBeUndefined();
    expect(ran).toEqual([[1, 2]]);
    expect(
      app.commands.list().map((command) => [command.id, command.title]),
    ).toEqual([["app:echo", "Echo"]]);

    handle.dispose();
    expect(app.commands.has("app:echo")).toBe(false);

    app.commands.register({
      id: "app:gated",
      available: () => false,
      handler: () => {
        ran.push("gated");
      },
    });
    await expect(app.commands.execute("app:gated")).resolves.toBeUndefined();
    expect(ran).toEqual([[1, 2]]);
  });
});
