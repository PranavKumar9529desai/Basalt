import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type App } from "./index";
import { MetadataClient } from "./MetadataClient";
import { createFakeTransport, type FakeTransport } from "./testing";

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

  it("persists settings and emits settings:changed only after the write lands", async () => {
    const seen: unknown[] = [];
    app.events.on("settings:changed", (payload) => seen.push(payload));

    await app.settings.set("theme", "light");

    expect(app.settings.get("theme")).toBe("light");
    expect(seen).toEqual([{ key: "theme", value: "light" }]);
    expect(transport.callsTo("set_setting")[0]?.args).toEqual({
      key: "theme",
      value: "light",
    });

    transport.setResult("set_setting", () => {
      throw new Error("persist failed");
    });
    await expect(app.settings.set("theme", "solarized")).rejects.toThrow(
      "persist failed",
    );
    expect(app.settings.get("theme")).toBe("light");
    expect(seen).toHaveLength(1);
  });

  it("refreshes settings from the boot payload", async () => {
    transport.setResult("boot", {
      settings: { theme: "light" },
      vault_settings: { fileSortOrder: "name-desc" },
    });

    await expect(app.settings.refresh()).resolves.toEqual({
      theme: "light",
      fileSortOrder: "name-desc",
    });
    expect(app.settings.get("theme")).toBe("light");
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
