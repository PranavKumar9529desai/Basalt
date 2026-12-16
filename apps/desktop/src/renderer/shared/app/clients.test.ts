import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type App } from "./index";
import { createFakeTransport, type FakeTransport } from "./testing";

describe("App clients", () => {
  let transport: FakeTransport;
  let app: App;

  beforeEach(() => {
    transport = createFakeTransport();
    app = createApp({
      directTransport: transport,
      listen: transport.listen,
      focusTarget: null,
      visibilityTarget: null,
      initialSettings: { theme: "dark" },
    });
  });

  afterEach(() => {
    app.dispose();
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

  it("applyAll applies a boot payload locally without a boot query or persist", async () => {
    expect(app.settings.getAll()).toEqual({ theme: "dark" });

    app.settings.applyAll({ theme: "light", fileSortOrder: "name-desc" });

    expect(app.settings.getAll()).toEqual({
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

  it("fake transport rejects unknown commands with a coded outcome", async () => {
    await expect(transport.send("definitely_not_a_command", {})).resolves.toMatchObject({
      ok: false,
      error: { code: "unknown_command", endpoint: "definitely_not_a_command" },
    });
    // A known command with no stub still resolves (stubbing is the test's job).
    await expect(transport.send("get_vault_revision", {})).resolves.toMatchObject({
      ok: true,
    });
  });

  it("fake transport honors AbortSignal and reports honest pending counts", async () => {
    const gate = Promise.withResolvers<unknown>();
    transport.setResult("get_vault_revision", () => gate.promise);

    const controller = new AbortController();
    const pending = transport.send("get_vault_revision", {}, {
      signal: controller.signal,
    });
    expect(transport.pendingCount).toBe(1);
    controller.abort();
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "aborted", endpoint: "get_vault_revision" },
    });
    expect(transport.pendingCount).toBe(0);

    const pre = new AbortController();
    pre.abort();
    await expect(
      transport.send("get_vault_revision", {}, { signal: pre.signal }),
    ).resolves.toMatchObject({ ok: false, error: { code: "aborted" } });
    gate.resolve({ generation: 1, revision: 1 });
  });
});
