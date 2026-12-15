import { describe, expect, it, vi } from "vitest";

import type { PluginInfo } from "./types";

type PluginHostClientCtor =
  (typeof import("../../shared/app/PluginHostClient"))["PluginHostClient"];
type PluginHostClientInstance = InstanceType<PluginHostClientCtor>;

const plugin = (id: string): PluginInfo =>
  ({ id, status: { kind: "loaded" } }) as unknown as PluginInfo;

interface RecordedCall {
  endpoint: string;
  args: Record<string, unknown> | undefined;
}

function createFakeTransport(results: Record<string, unknown>) {
  const calls: RecordedCall[] = [];
  const send = async (endpoint: string, args?: Record<string, unknown>) => {
    calls.push({ endpoint, args });
    const result = results[endpoint];
    if (result instanceof Error) {
      return {
        ok: false,
        error: { code: "internal", endpoint, message: result.message },
      };
    }
    if (
      result !== null &&
      typeof result === "object" &&
      "ok" in result &&
      typeof (result as { ok?: unknown }).ok === "boolean"
    ) {
      return result;
    }
    return {
      ok: true,
      value:
        typeof result === "function"
          ? (result as (a: Record<string, unknown> | undefined) => unknown)(
              args,
            )
          : result,
    };
  };
  const transport = { send };
  return { calls, transport: transport as never };
}

function createLegacyTransport(results: Record<string, unknown>) {
  const calls: RecordedCall[] = [];
  const query = async (endpoint: string, args?: Record<string, unknown>) => {
    calls.push({ endpoint, args });
    const result = results[endpoint];
    if (result instanceof Error) throw result;
    return typeof result === "function"
      ? (result as (a: Record<string, unknown> | undefined) => unknown)(args)
      : result;
  };
  const transport = {
    query,
    bulk: query,
    host: query,
    listen: async () => () => {},
  };
  return { calls, transport: transport as never };
}

function createFakeEvents() {
  const emitted: Array<{ topic: string; payload: unknown }> = [];
  let resetHandler: (() => void) | null = null;
  const events = {
    on: (topic: string, handler: () => void) => {
      if (topic === "vault:reset") resetHandler = handler;
      return () => {
        if (resetHandler === handler) resetHandler = null;
      };
    },
    emit: (topic: string, payload: unknown) => {
      emitted.push({ topic, payload });
    },
  };
  return {
    emitted,
    events: events as never,
    fireVaultReset: () => resetHandler?.(),
    hasResetHandler: () => resetHandler !== null,
  };
}

async function createClient(
  results: Record<string, unknown>,
  withEvents = true,
): Promise<{
  client: PluginHostClientInstance;
  calls: RecordedCall[];
  fakeEvents: ReturnType<typeof createFakeEvents>;
}> {
  const { PluginHostClient } =
    await import("../../shared/app/PluginHostClient");
  const fakeTransport = createFakeTransport(results);
  const fakeEvents = createFakeEvents();
  const client = withEvents
    ? new PluginHostClient(fakeTransport.transport, fakeEvents.events)
    : new PluginHostClient(fakeTransport.transport);
  return { client, calls: fakeTransport.calls, fakeEvents };
}

async function createLegacyClient(
  results: Record<string, unknown>,
): Promise<{
  client: PluginHostClientInstance;
  calls: RecordedCall[];
}> {
  const { PluginHostClient } =
    await import("../../shared/app/PluginHostClient");
  const fakeTransport = createLegacyTransport(results);
  const client = new PluginHostClient(fakeTransport.transport);
  return { client, calls: fakeTransport.calls };
}

describe("PluginHostClient", () => {
  it("caches the plugin list on load and emits plugins:changed", async () => {
    const loaded = [plugin("p1")];
    const { client, calls, fakeEvents } = await createClient({
      list_plugins: loaded,
    });

    const seen: PluginInfo[][] = [];
    const unsubscribe = client.subscribe(() => seen.push(client.plugins));

    const result = await client.loadPlugins();

    expect(result).toBe(loaded);
    expect(client.plugins).toBe(loaded);
    expect(client.isLoading).toBe(false);
    expect(client.error).toBeNull();
    expect(calls.map((c) => c.endpoint)).toEqual(["list_plugins"]);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1]).toBe(loaded);
    expect(fakeEvents.emitted.length).toBeGreaterThan(0);
    expect(fakeEvents.emitted[fakeEvents.emitted.length - 1]).toEqual({
      topic: "plugins:changed",
      payload: { revision: client.revision },
    });
    unsubscribe();
    client.dispose();
  });

  it("records load failures without dropping the cached list", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = await createClient({
      list_plugins: new Error("down"),
    });

    await expect(client.loadPlugins()).resolves.toEqual([]);
    expect(client.error).toBe("Failed to load plugins.");
    expect(client.errorCode).toBe("internal");
    expect(client.isLoading).toBe(false);
    errorSpy.mockRestore();
    client.dispose();
  });

  it("caches setEnabled results and forwards command endpoints", async () => {
    const toggled = [plugin("p1")];
    const { client, calls } = await createClient({
      set_plugin_enabled: toggled,
      run_plugin_command: undefined,
      dispatch_plugin_event: undefined,
      plugin_ui_prompt_result: undefined,
    });

    await expect(client.setEnabled("p1", false)).resolves.toBe(toggled);
    expect(client.plugins).toBe(toggled);

    await client.runCommand("p1:hello");
    await client.dispatchEvent("ready", "{}");
    await client.promptResult(3, null);

    expect(calls).toEqual([
      { endpoint: "set_plugin_enabled", args: { id: "p1", enabled: false } },
      { endpoint: "run_plugin_command", args: { command_id: "p1:hello" } },
      {
        endpoint: "dispatch_plugin_event",
        args: { event: "ready", payload: "{}" },
      },
      {
        endpoint: "plugin_ui_prompt_result",
        args: { prompt_id: 3, value: null },
      },
    ]);
    client.dispose();
  });

  it("records toggle failures as error state instead of rejecting", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = await createClient({
      set_plugin_enabled: new Error("down"),
    });
    let notifications = 0;
    client.subscribe(() => {
      notifications += 1;
    });

    await expect(client.setEnabled("p1", false)).resolves.toEqual([]);
    expect(client.error).toBe("Failed to toggle plugin.");
    expect(notifications).toBe(1);
    errorSpy.mockRestore();
    client.dispose();
  });

  it("does not query the transport after dispose in setEnabled", async () => {
    const { client, calls } = await createClient({
      set_plugin_enabled: [plugin("p1")],
    });
    client.dispose();

    await expect(client.setEnabled("p1", false)).resolves.toEqual([]);
    expect(calls).toEqual([]);
  });

  it("passes list reads through the transport", async () => {
    const listed = [plugin("p1")];
    const { client } = await createClient({ list_plugins: listed });

    await expect(client.list()).resolves.toBe(listed);
    await expect(client.listPlugins()).resolves.toBe(listed);
    client.dispose();
  });

  it("applies registry contributions and notifies on mutation", async () => {
    const { client, fakeEvents } = await createClient({});

    let notifications = 0;
    client.subscribe(() => {
      notifications += 1;
    });

    client.setStatusBarItem({
      pluginId: "p1",
      text: "ready",
      tooltip: "",
    });
    client.setStatusBarItem({
      pluginId: "p2",
      text: "other",
      tooltip: "",
    });
    client.addRibbonItem({
      pluginId: "p1",
      icon: "plug",
      tooltip: "Run",
      commandId: "p1:run",
    });
    client.addEditorExtension({
      pluginId: "p1",
      specKind: "widget",
      jsonPayload: "{}",
    });

    expect(Object.keys(client.statusBarItems).sort()).toEqual(["p1", "p2"]);
    expect(client.ribbonItems).toHaveLength(1);
    expect(client.editorExtensions).toHaveLength(1);
    expect(notifications).toBe(4);

    client.cleanupInactivePlugins(new Set(["p1"]));
    expect(Object.keys(client.statusBarItems)).toEqual(["p1"]);
    expect(notifications).toBe(5);

    client.removeStatusBarItem("missing");
    expect(notifications).toBe(5);

    expect(fakeEvents.emitted.map((e) => e.topic)).toEqual([
      "plugins:changed",
      "plugins:changed",
      "plugins:changed",
      "plugins:changed",
      "plugins:changed",
    ]);
    client.dispose();
  });

  it("clears the registry on vault:reset and stops after dispose", async () => {
    const { client, fakeEvents } = await createClient({
      list_plugins: [plugin("p1")],
    });
    await client.loadPlugins();
    client.setStatusBarItem({
      pluginId: "p1",
      text: "ready",
      tooltip: "",
    });
    expect(fakeEvents.hasResetHandler()).toBe(true);

    fakeEvents.fireVaultReset();
    expect(client.plugins).toEqual([]);
    expect(client.statusBarItems).toEqual({});

    client.setStatusBarItem({
      pluginId: "p1",
      text: "ready",
      tooltip: "",
    });
    client.dispose();
    expect(fakeEvents.hasResetHandler()).toBe(false);

    fakeEvents.fireVaultReset();
    expect(client.statusBarItems).toEqual({
      p1: { pluginId: "p1", text: "ready", tooltip: "" },
    });
  });

  it("surfaces coded transport failures on load and toggle", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = await createClient({
      list_plugins: {
        ok: false,
        error: { code: "not_found", endpoint: "list_plugins", message: "nope" },
      },
      set_plugin_enabled: {
        ok: false,
        error: {
          code: "conflict",
          endpoint: "set_plugin_enabled",
          message: "stale",
        },
      },
    });

    await client.loadPlugins();
    expect(client.error).toBe("Failed to load plugins.");
    expect(client.errorCode).toBe("not_found");

    await client.setEnabled("p1", true);
    expect(client.error).toBe("Failed to toggle plugin.");
    expect(client.errorCode).toBe("conflict");

    await expect(client.list()).rejects.toMatchObject({
      name: "PluginTransportError",
      code: "not_found",
      endpoint: "list_plugins",
    });
    errorSpy.mockRestore();
    client.dispose();
  });

  it("runs over a legacy query transport through the adapter", async () => {
    const listed = [plugin("p1")];
    const { client, calls } = await createLegacyClient({
      list_plugins: listed,
      set_plugin_enabled: new Error("down"),
    });

    await expect(client.loadPlugins()).resolves.toBe(listed);
    expect(client.plugins).toBe(listed);
    expect(client.errorCode).toBeNull();

    await client.setEnabled("p1", false);
    expect(client.error).toBe("Failed to toggle plugin.");
    expect(client.errorCode).toBe("internal");
    expect(calls.map((c) => c.endpoint)).toEqual([
      "list_plugins",
      "set_plugin_enabled",
    ]);
    client.dispose();
  });

  it("ignores an in-flight toggle that lands after dispose", async () => {
    const { PluginHostClient } =
      await import("../../shared/app/PluginHostClient");
    let release!: (value: unknown) => void;
    const pending = new Promise<unknown>((resolve) => {
      release = resolve;
    });
    const transport = {
      send: async () => ({ ok: true, value: await pending }),
    } as never;
    const client = new PluginHostClient(transport);

    const toggling = client.setEnabled("p1", false);
    client.dispose();
    release([plugin("p1")]);

    await expect(toggling).resolves.toEqual([]);
    expect(client.plugins).toEqual([]);
    expect(client.error).toBeNull();
  });

  it("works without attached events", async () => {
    const { client } = await createClient(
      { list_plugins: [plugin("p1")] },
      false,
    );

    await client.loadPlugins();
    expect(client.plugins).toHaveLength(1);

    client.reset();
    expect(client.plugins).toEqual([]);
    client.dispose();
  });
});
