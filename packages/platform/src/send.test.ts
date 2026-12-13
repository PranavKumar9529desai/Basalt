import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FrameKind,
  decodeCommandRequest,
  decodeFrame,
  encodeFrame,
} from "./wire/frame";
import type { HostEndpoint } from "./hostEndpoints";

type EventHandler = (payload: unknown) => void;

class FakeBridge {
  readonly calls: Array<[string, unknown]> = [];
  readonly results = new Map<string, unknown>();
  readonly listeners = new Map<string, Set<EventHandler>>();
  fail = false;

  async invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    this.calls.push([cmd, args]);
    if (this.fail) throw new Error("host exploded");
    const key = typeof args?.action === "string" ? `${cmd}:${args.action}` : cmd;
    if (this.results.has(key)) return this.results.get(key) as T;
    return { cmd, args } as T;
  }

  listen<T>(event: string, handler: (payload: T) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as EventHandler);
    return () => {
      set.delete(handler as EventHandler);
    };
  }

  emit(event: string, payload: unknown): void {
    for (const handler of this.listeners.get(event) ?? []) handler(payload);
  }
}

type MessageListener = (event: {
  source: unknown;
  data: unknown;
  ports: MessagePort[];
}) => void;

class FakeWindow {
  basalt?: FakeBridge;
  private readonly listeners = new Set<MessageListener>();
  private readonly ports: MessagePort[] = [];

  constructor(basalt?: FakeBridge) {
    this.basalt = basalt;
  }

  addEventListener(type: string, listener: MessageListener): void {
    if (type === "message") this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: MessageListener): void {
    this.listeners.delete(listener);
  }

  postMessage(data: unknown): void {
    if (data !== "basalt:core-ready") return;
    const port = this.ports.shift();
    if (!port) return;
    for (const listener of this.listeners) {
      listener({ source: this, data: "basalt:core-port", ports: [port] });
    }
  }

  queuePort(port: MessagePort): void {
    this.ports.push(port);
  }

  deliver(port: MessagePort): void {
    for (const listener of this.listeners) {
      listener({ source: this, data: "basalt:core-port", ports: [port] });
    }
  }
}

class FakePort {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly sent: Uint8Array[] = [];
  failWith?: string;
  stall = false;

  postMessage(message: Uint8Array): void {
    this.sent.push(message);
    if (this.stall) return;
    const frame = decodeFrame(message);
    const generation = frame.generation;
    queueMicrotask(() =>
      this.onmessage?.({
        data: this.failWith
          ? encodeFrame(
              FrameKind.Error,
              frame.requestId,
              generation,
              new TextEncoder().encode(this.failWith),
            )
          : encodeFrame(
              FrameKind.Response,
              frame.requestId,
              generation,
              new TextEncoder().encode("ok"),
            ),
      }),
    );
  }

  start(): void {}

  close(): void {
    this.onclose?.();
  }
}

describe("send seam", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it("routes a host command through the host adapter with typed args", async () => {
    const bridge = new FakeBridge();
    vi.stubGlobal("window", new FakeWindow(bridge));
    const { hostCommands } = await import("./generated/host-commands");

    const outcome = await hostCommands.host_open_url({
      url: "https://example.com",
    });

    expect(outcome).toEqual({
      ok: true,
      value: { cmd: "host_open_url", args: { url: "https://example.com" } },
    });
    expect(bridge.calls).toEqual([
      ["host_open_url", { url: "https://example.com" }],
    ]);
  });

  it("routes a query through the host adapter without args", async () => {
    const bridge = new FakeBridge();
    vi.stubGlobal("window", new FakeWindow(bridge));
    const { queries } = await import("./generated/host-commands");

    const outcome = await queries.boot();

    expect(outcome.ok).toBe(true);
    expect(bridge.calls).toEqual([["boot", undefined]]);
  });

  it("resolves a failed request to a typed failure, not an empty success", async () => {
    const bridge = new FakeBridge();
    bridge.fail = true;
    vi.stubGlobal("window", new FakeWindow(bridge));
    const { queries } = await import("./generated/host-commands");

    const outcome = await queries.boot();

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error).toMatchObject({
        code: "request_failed",
        endpoint: "boot",
        message: "host exploded",
      });
    }
  });

  it("routes a bulk read over the core port, never the host router", async () => {
    const bridge = new FakeBridge();
    const win = new FakeWindow(bridge);
    const port = new FakePort();
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);
    const { bulk } = await import("./generated/host-commands");

    const outcome = await bulk.get_vault_tree();

    expect(outcome.ok).toBe(true);
    expect(bridge.calls).toEqual([]);
    expect(port.sent).toHaveLength(1);
    const request = decodeFrame(port.sent[0]);
    expect(request.kind).toBe(FrameKind.Request);
    expect(decodeCommandRequest(request.payload)).toEqual({
      command: "get_vault_tree",
    });
  });

  it("delivers typed bulk arguments over the core port", async () => {
    const bridge = new FakeBridge();
    const win = new FakeWindow(bridge);
    const port = new FakePort();
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);
    const { bulk } = await import("./generated/host-commands");

    const outcome = await bulk.get_vault_tree({ sortOrder: "name-asc" });

    expect(outcome.ok).toBe(true);
    expect(bridge.calls).toEqual([]);
    expect(decodeCommandRequest(decodeFrame(port.sent[0]).payload)).toEqual({
      command: "get_vault_tree",
      args: { sortOrder: "name-asc" },
    });
  });

  it("routes get_graph over the core port as typed bytes", async () => {
    const bridge = new FakeBridge();
    const win = new FakeWindow(bridge);
    const port = new FakePort();
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);
    const { bulk } = await import("./generated/host-commands");

    const outcome = await bulk.get_graph();

    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.value).toBeInstanceOf(Uint8Array);
    expect(bridge.calls).toEqual([]);
    expect(decodeCommandRequest(decodeFrame(port.sent[0]).payload)).toEqual({
      command: "get_graph",
    });
  });

  it("shapes a failed bulk read as a typed failure, not an empty success", async () => {
    const bridge = new FakeBridge();
    const win = new FakeWindow(bridge);
    const port = new FakePort();
    port.failWith = "core exploded";
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);
    const { bulk } = await import("./generated/host-commands");

    const outcome = await bulk.get_graph();

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error).toMatchObject({
        code: "request_failed",
        endpoint: "get_graph",
        message: "core exploded",
      });
    }
    expect(bridge.calls).toEqual([]);
  });

  it("rejects a bulk endpoint forced onto the host router at runtime", async () => {
    const bridge = new FakeBridge();
    vi.stubGlobal("window", new FakeWindow(bridge));
    const { send, hostCommandId } = await import("./send");

    const outcome = await send(
      hostCommandId("get_vault_tree" as unknown as HostEndpoint),
    );

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.code).toBe("bulk_on_host_router");
    }
    expect(bridge.calls).toEqual([]);
  });

  it("shapes a web-adapter failure once at load", async () => {
    vi.stubGlobal("window", undefined);
    const { hostCommands } = await import("./generated/host-commands");

    const outcome = await hostCommands.host_open_url({
      url: "https://example.com",
    });

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.code).toBe("transport_unavailable");
    }
  });

  it("stamps a bulk read with the active generation", async () => {
    const win = new FakeWindow(new FakeBridge());
    const port = new FakePort();
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);
    const { bulk } = await import("./generated/host-commands");
    const { adoptGeneration } = await import("./send");
    adoptGeneration(4);

    const outcome = await bulk.get_vault_tree();

    expect(outcome.ok).toBe(true);
    expect(decodeFrame(port.sent[0]).generation).toBe(4);
  });

  it("adopts the generation carried by a core event", async () => {
    const win = new FakeWindow(new FakeBridge());
    vi.stubGlobal("window", win);
    const { listen } = await import("./index");
    const { snapshotGeneration } = await import("./send");
    const bridge = win.basalt as FakeBridge;

    const unsubscribe = await listen("vault::stage", () => {});
    bridge.emit("vault::stage", { generation: 5, stage: "ready" });

    expect(snapshotGeneration()).toBe(5);
    unsubscribe();
  });

  it("adopts the generation reported by a vault revision response", async () => {
    const bridge = new FakeBridge();
    bridge.results.set("get_vault_revision", { generation: 6, revision: 2 });
    vi.stubGlobal("window", new FakeWindow(bridge));
    const { queries } = await import("./generated/host-commands");
    const { snapshotGeneration } = await import("./send");

    await queries.get_vault_revision();

    expect(snapshotGeneration()).toBe(6);
  });

  it("drops bytes for a generation a core event already superseded", async () => {
    const bridge = new FakeBridge();
    const win = new FakeWindow(bridge);
    const port = new FakePort();
    port.stall = true;
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);
    const { listen } = await import("./index");
    const { bulk } = await import("./generated/host-commands");
    const { snapshotGeneration } = await import("./send");

    const unsubscribe = await listen("vault::stage", () => {});
    bridge.emit("vault::stage", { generation: 4, stage: "ready" });

    const pending = bulk.get_vault_tree();
    await Promise.resolve();
    expect(decodeFrame(port.sent[0]).generation).toBe(4);

    // The index finished for a newer generation while the read was in flight.
    bridge.emit("vault::stage", { generation: 5, stage: "ready" });
    expect(snapshotGeneration()).toBe(5);
    port.onmessage?.({
      data: encodeFrame(
        FrameKind.Response,
        decodeFrame(port.sent[0]).requestId,
        4,
        new TextEncoder().encode("ok"),
      ),
    });

    const outcome = await pending;

    expect(outcome).toMatchObject({
      ok: false,
      error: {
        code: "stale_generation",
        endpoint: "get_vault_tree",
        expected: 5,
        received: 4,
      },
    });
    unsubscribe();
  });

  it("returns a typed stale outcome when the vault switches before bytes land", async () => {
    const win = new FakeWindow(new FakeBridge());
    const port = new FakePort();
    port.stall = true;
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);
    const { bulk } = await import("./generated/host-commands");
    const { adoptGeneration, advanceGeneration } = await import("./send");
    adoptGeneration(4);
    const pending = bulk.get_vault_tree();
    await Promise.resolve();
    advanceGeneration();
    port.onmessage?.({
      data: encodeFrame(
        FrameKind.Response,
        decodeFrame(port.sent[0]).requestId,
        4,
        new TextEncoder().encode("ok"),
      ),
    });

    const outcome = await pending;

    expect(outcome).toMatchObject({
      ok: false,
      error: {
        code: "stale_generation",
        endpoint: "get_vault_tree",
        expected: 5,
        received: 4,
      },
    });
    expect("value" in outcome).toBe(false);
  });

  it("returns a typed restart outcome when the port is replaced mid-read", async () => {
    const win = new FakeWindow(new FakeBridge());
    const stalled = new FakePort();
    stalled.stall = true;
    win.queuePort(stalled as unknown as MessagePort);
    vi.stubGlobal("window", win);
    const { bulk } = await import("./generated/host-commands");

    const pending = bulk.get_vault_tree();
    await Promise.resolve();
    win.deliver(new FakePort() as unknown as MessagePort);

    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "core_restarted", endpoint: "get_vault_tree" },
    });
  });
});

describe("host command callers at the typed seam", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
  });

  it("sends shell and window capabilities with typed arguments", async () => {
    const bridge = new FakeBridge();
    vi.stubGlobal("window", new FakeWindow(bridge));
    const { openUrl, getCurrentWindow } = await import("./index");

    await openUrl("https://example.com");
    await getCurrentWindow().minimize();

    expect(bridge.calls).toEqual([
      ["host_open_url", { url: "https://example.com" }],
      ["host_window", { action: "minimize" }],
    ]);
  });

  it("reads a maximized state as a typed boolean", async () => {
    const bridge = new FakeBridge();
    bridge.results.set("host_window:is_maximized", true);
    vi.stubGlobal("window", new FakeWindow(bridge));
    const { getCurrentWindow } = await import("./index");

    await expect(getCurrentWindow().isMaximized()).resolves.toBe(true);
  });

  it("surfaces a failed clipboard read instead of empty text", async () => {
    const bridge = new FakeBridge();
    bridge.fail = true;
    vi.stubGlobal("window", new FakeWindow(bridge));
    const { clipboard } = await import("./index");

    await expect(clipboard.readText()).rejects.toMatchObject({
      name: "SendError",
      failure: {
        code: "request_failed",
        endpoint: "host_clipboard_read_text",
      },
    });
  });

  it("surfaces a failed widget mint instead of null", async () => {
    const bridge = new FakeBridge();
    bridge.fail = true;
    vi.stubGlobal("window", new FakeWindow(bridge));
    const { mintWidget } = await import("./index");

    await expect(mintWidget("assets/a.html")).rejects.toMatchObject({
      name: "SendError",
      failure: { endpoint: "host_widget_mint" },
    });
  });

  it("surfaces a failed spellcheck read instead of an empty list", async () => {
    const bridge = new FakeBridge();
    bridge.fail = true;
    vi.stubGlobal("window", new FakeWindow(bridge));
    const { spellcheck } = await import("./index");

    await expect(spellcheck.getLanguages()).rejects.toMatchObject({
      name: "SendError",
      failure: { endpoint: "host_spellcheck_get_languages" },
    });
  });
});
