import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";

const mocks = vi.hoisted(() => ({
  fork: vi.fn(),
  getAppPath: vi.fn(() => "/app"),
  getPath: vi.fn(() => "/user-data"),
}));

vi.mock("electron", () => ({
  app: { getAppPath: mocks.getAppPath, getPath: mocks.getPath },
  BrowserWindow: class {},
  MessageChannelMain: class {
    port1 = { peer: "renderer" };
    port2 = { peer: "core" };
  },
  utilityProcess: { fork: mocks.fork },
}));

// Both entry candidates resolve: the supervisor only needs a path to fork.
vi.mock("node:fs", () => ({ default: { existsSync: () => true } }));

import { CoreHost } from "./coreHost";

type Posted = Record<string, unknown>;

class FakeCore {
  readonly posted: Posted[] = [];
  private readonly listeners = new Map<
    string,
    Array<(value: unknown) => void>
  >();

  /** When set, `set_vault` responses wait for {@link releaseSetVault}. */
  holdSetVault = false;
  private heldSetVaultId: number | null = null;

  constructor(private readonly vaultPath: string | null = "/vault/one") {
    queueMicrotask(() => this.emit("message", { type: "ready" }));
  }

  releaseSetVault(): void {
    const id = this.heldSetVaultId;
    this.heldSetVaultId = null;
    queueMicrotask(() =>
      this.emit("message", {
        type: "rpc-result",
        id,
        ok: true,
        result: { vault_path: this.vaultPath },
      }),
    );
  }

  on(event: string, listener: (value: unknown) => void): void {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
  }

  postMessage(message: Posted): void {
    this.posted.push(message);
    const id = message.id;
    const payload = message.payload as { path?: string } | undefined;
    switch (message.type) {
      case "rpc": {
        if (message.command === "set_vault" && this.holdSetVault) {
          this.heldSetVaultId = id as number;
          return;
        }
        const result = VAULT_COMMANDS.has(String(message.command))
          ? { vault_path: payload?.path ?? this.vaultPath }
          : { generation: 1, revision: 1 };
        if (VAULT_COMMANDS.has(String(message.command))) {
          queueMicrotask(() => this.emit("message", { type: "active-vault", path: (result as {vault_path:string|null}).vault_path }));
        }
        queueMicrotask(() =>
          this.emit("message", { type: "rpc-result", id, ok: true, result }),
        );
        return;
      }
      case "stats":
        queueMicrotask(() =>
          this.emit("message", {
            type: "stats-result",
            id,
            ok: true,
            result: "",
          }),
        );
        return;
      default:
        return;
    }
  }

  emit(event: string, value: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(value);
  }

  kill(): void {}
}

const VAULT_COMMANDS = new Set(["boot", "set_vault", "open_vault"]);

function emitActiveVault(child: FakeCore, path: string | null): void {
  child.emit("message", { type: "active-vault", path });
}

function fakeWindow(): BrowserWindow {
  return {
    isDestroyed: () => false,
    webContents: { postMessage: vi.fn(), send: vi.fn() },
  } as unknown as BrowserWindow;
}

describe("core supervisor recovery", () => {
  const children: FakeCore[] = [];
  let holdSetVault = false;

  beforeEach(() => {
    children.length = 0;
    holdSetVault = false;
    mocks.fork.mockImplementation(() => {
      const child = new FakeCore();
      child.holdSetVault = holdSetVault;
      children.push(child);
      return child;
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("records the vault a boot response attached to", async () => {
    const host = new CoreHost();
    host.start();
    await host.whenReady();

    await expect(host.call("boot")).resolves.toMatchObject({
      vault_path: "/vault/one",
    });
    expect(host.activeVaultRoot()).toBe("/vault/one");
  });

  it("updates root from active-vault announcement (transport-independent)", async () => {
    const host = new CoreHost();
    host.start();
    await host.whenReady();

    emitActiveVault(children[0], "/vault/direct");
    expect(host.activeVaultRoot()).toBe("/vault/direct");

    emitActiveVault(children[0], null);
    expect(host.activeVaultRoot()).toBeNull();
  });

  it("re-attaches the active vault and brokers a port after a crash", async () => {
    vi.useFakeTimers();
    const host = new CoreHost();
    const window = fakeWindow();
    host.setWindow(window);
    host.start();
    await host.whenReady();
    await host.call("boot");
    expect(host.activeVaultRoot()).toBe("/vault/one");
    expect(children).toHaveLength(1);

    children[0].emit("exit", 1);
    await vi.advanceTimersByTimeAsync(500);

    expect(children).toHaveLength(2);
    const respawned = children[1];
    const setVault = respawned.posted.find(
      (message) => message.type === "rpc" && message.command === "set_vault",
    );
    expect(setVault?.payload).toEqual({ path: "/vault/one" });
    expect(window.webContents.postMessage).toHaveBeenCalledWith(
      "basalt:core-port",
      null,
      [expect.anything()],
    );
  });

  it("serves RPC calls again once the respawned core re-attached the vault", async () => {
    vi.useFakeTimers();
    const host = new CoreHost();
    host.setWindow(fakeWindow());
    host.start();
    await host.whenReady();
    await host.call("boot");

    children[0].emit("exit", 1);
    await vi.advanceTimersByTimeAsync(500);

    await expect(host.call("get_vault_revision")).resolves.toEqual({
      generation: 1,
      revision: 1,
    });
  });

  it("re-attaches the vault when a call spawns the core before the backoff ends", async () => {
    vi.useFakeTimers();
    const host = new CoreHost();
    host.setWindow(fakeWindow());
    host.start();
    await host.whenReady();
    await host.call("boot");

    children[0].emit("exit", 1);
    const revived = host.call("get_vault_revision");
    await vi.advanceTimersByTimeAsync(1);

    await expect(revived).resolves.toEqual({ generation: 1, revision: 1 });
    expect(children).toHaveLength(2);
    expect(
      children[1].posted.some((message) => message.command === "set_vault"),
    ).toBe(true);

    // The scheduled respawn leaves the early-spawned process in place.
    await vi.advanceTimersByTimeAsync(500);
    expect(children).toHaveLength(2);
  });

  it("holds an external call issued during respawn until set_vault completes", async () => {
    vi.useFakeTimers();
    holdSetVault = true;
    const host = new CoreHost();
    host.setWindow(fakeWindow());
    host.start();
    await host.whenReady();
    await host.call("boot");
    holdSetVault = false;

    children[0].emit("exit", 1);
    // Arm the gate for the respawned child before the backoff spawns it.
    holdSetVault = true;
    await vi.advanceTimersByTimeAsync(500);

    expect(children).toHaveLength(2);
    const respawned = children[1];
    const commandsBeforeRelease = () =>
      respawned.posted
        .filter((message) => message.type === "rpc")
        .map((message) => message.command);
    expect(commandsBeforeRelease()).toEqual(["set_vault"]);

    const external = host.call("get_vault_revision");
    await vi.advanceTimersByTimeAsync(1);
    // The external RPC stays gated behind the held re-attach.
    expect(commandsBeforeRelease()).toEqual(["set_vault"]);

    respawned.releaseSetVault();
    await expect(external).resolves.toEqual({ generation: 1, revision: 1 });
    expect(commandsBeforeRelease()).toEqual([
      "set_vault",
      "get_vault_revision",
    ]);
  });

  it("brokers a port without a set_vault when no vault was attached", async () => {
    vi.useFakeTimers();
    const host = new CoreHost();
    const window = fakeWindow();
    host.setWindow(window);
    host.start();
    await host.whenReady();

    children[0].emit("exit", 1);
    await vi.advanceTimersByTimeAsync(500);

    expect(children).toHaveLength(2);
    expect(
      children[1].posted.some((message) => message.command === "set_vault"),
    ).toBe(false);
    expect(window.webContents.postMessage).toHaveBeenCalledWith(
      "basalt:core-port",
      null,
      [expect.anything()],
    );
  });

  it("routes explicit indexing-complete lifecycle to trim/bench callbacks", async () => {
    const host = new CoreHost();
    host.start();
    await host.whenReady();
    const seen: string[] = [];
    host.onIndexingComplete(() => {
      seen.push("complete");
      host.trim();
    });

    children[0].emit("message", { type: "indexing-complete" });

    expect(seen).toEqual(["complete"]);
    expect(
      children[0].posted.some((message) => message.type === "trim"),
    ).toBe(true);
  });

  it("forwards legacy plugin-event relay messages without touching lifecycle state", async () => {
    const host = new CoreHost();
    const window = fakeWindow();
    host.setWindow(window);
    host.start();
    await host.whenReady();
    let indexed = 0;
    host.onIndexingComplete(() => {
      indexed += 1;
    });

    children[0].emit("message", {
      type: "plugin-event",
      event: "plugin://event",
      payload: { pluginId: "p1", event: "ready", jsonPayload: "{}" },
    });

    expect(window.webContents.send).toHaveBeenCalledWith("plugin://event", {
      pluginId: "p1",
      event: "ready",
      jsonPayload: "{}",
    });
    expect(indexed).toBe(0);
    expect(host.activeVaultRoot()).toBeNull();
  });

  it("stays down once shutdown is requested", async () => {
    vi.useFakeTimers();
    const host = new CoreHost();
    host.start();
    await host.whenReady();

    host.shutdown();
    children[0].emit("exit", 0);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(children).toHaveLength(1);
  });

  it("drops a superseded brokerPort call and skips destroyed windows on reload", async () => {
    const host = new CoreHost();
    const window = fakeWindow();
    const first = host.brokerPort(window);
    const second = host.brokerPort(window);
    await Promise.all([first, second]);

    expect(window.webContents.postMessage).toHaveBeenCalledTimes(1);
    expect(
      children[0].posted.filter((message) => message.type === "core-port"),
    ).toHaveLength(1);

    // Re-brokering on a subsequent top-level reload delivers a fresh port.
    await host.brokerPort(window);
    expect(window.webContents.postMessage).toHaveBeenCalledTimes(2);

    const destroyed = {
      isDestroyed: () => true,
      webContents: { postMessage: vi.fn(), send: vi.fn() },
    } as unknown as BrowserWindow;
    await host.brokerPort(destroyed);
    expect(destroyed.webContents.postMessage).not.toHaveBeenCalled();
  });
});
