import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type App, type CoreTransport } from "./index";
import type { DirectTransport } from "./transport";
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
    const fakeSend = transport.query as unknown as (
      command: string,
      args?: Record<string, unknown>,
    ) => Promise<unknown>;
    const fakeDirect: DirectTransport = {
        send: async (command, args) => ({
          ok: true,
          value: (await fakeSend(command, args)) as never,
        }),
        sendBinary: async (command, args) => ({
          ok: true,
          value: (await fakeSend(command, args)) as never,
        }),
        sendBytes: async (command, args) => ({
          ok: true,
          value: (await fakeSend(command, args)) as never,
        }),
        attachPort: () => undefined,
        shutdown: () => undefined,
        pendingCount: 0,
        droppedFrames: 0,
    };
    app = createApp({
      transport,
      directTransport: fakeDirect,
      focusTarget: null,
      visibilityTarget: null,
      initialSettings: { theme: "dark" },
    });
  });

  afterEach(() => {
    app.dispose();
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
