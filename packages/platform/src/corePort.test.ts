import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FRAME_HEADER_BYTES,
  FrameKind,
  decodeCommandRequest,
  decodeFrame,
  encodeFrame,
} from "./wire/frame";

/** Minimal stand-in for the renderer window's message channel API. */
class FakePort {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  sent: Uint8Array[] = [];
  closed = false;

  constructor(
    private readonly respond: ((request: Uint8Array) => Uint8Array) | null,
  ) {}

  postMessage(message: Uint8Array): void {
    this.sent.push(message);
    if (!this.respond) return;
    const reply = this.respond(message);
    queueMicrotask(() => this.onmessage?.({ data: reply }));
  }

  start(): void {}

  close(): void {
    this.closed = true;
    this.onclose?.();
  }
}

type MessageListener = (event: {
  source: unknown;
  data: unknown;
  ports: MessagePort[];
}) => void;

class FakeWindow {
  readonly posted: unknown[] = [];
  private readonly listeners = new Set<MessageListener>();
  private readonly pendingPorts: MessagePort[] = [];

  addEventListener(type: string, listener: MessageListener): void {
    if (type === "message") this.listeners.add(listener);
  }

  removeEventListener(type: string, listener: MessageListener): void {
    if (type === "message") this.listeners.delete(listener);
  }

  postMessage(data: unknown, _origin?: string, ports?: MessagePort[]): void {
    this.posted.push({ data, ports });
    if (data !== "basalt:core-ready") return;
    // The preload answers a ready signal with the port it is holding.
    const pending = this.pendingPorts.shift();
    if (pending) this.deliver(pending);
  }

  queuePort(port: MessagePort): void {
    this.pendingPorts.push(port);
  }

  deliver(port: MessagePort): void {
    for (const listener of this.listeners) {
      listener({ source: this, data: "basalt:core-port", ports: [port] });
    }
  }
}

function echoPort(): FakePort {
  return new FakePort((request) => {
    const frame = decodeFrame(request);
    const payload = new Uint8Array([1, 2, 3, 4]);
    return encodeFrame(
      FrameKind.Response,
      frame.requestId,
      frame.generation,
      payload,
    );
  });
}

describe("coreBulk", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("resolves the response for its own request id", async () => {
    const win = new FakeWindow();
    const port = echoPort();
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);

    // Dynamic import is the point: each case needs a fresh module instance
    // because the port connection is module-scoped state.
    const { coreBulk } = await import("./corePort");
    const bytes = await coreBulk("get_vault_tree", 0);
    expect([...bytes]).toEqual([1, 2, 3, 4]);
    expect(port.sent).toHaveLength(1);
    const request = decodeFrame(port.sent[0]);
    expect(request.kind).toBe(FrameKind.Request);
    expect(decodeCommandRequest(request.payload)).toEqual({
      command: "get_vault_tree",
    });
    expect(port.sent[0].byteLength).toBe(
      FRAME_HEADER_BYTES + request.payload.byteLength,
    );
  });

  it("transmits bulk arguments in the request frame", async () => {
    const win = new FakeWindow();
    const port = echoPort();
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);

    const { coreBulk } = await import("./corePort");
    await coreBulk("get_vault_tree", 0, { sortOrder: "name-asc" });

    expect(decodeCommandRequest(decodeFrame(port.sent[0]).payload)).toEqual({
      command: "get_vault_tree",
      args: { sortOrder: "name-asc" },
    });
  });

  it("rejects an in-flight request when the core restarts", async () => {
    const win = new FakeWindow();
    const stalled = new FakePort(null);
    win.queuePort(stalled as unknown as MessagePort);
    vi.stubGlobal("window", win);

    // Dynamic import is the point: each case needs a fresh module instance
    // because the port connection is module-scoped state.
    const { coreBulk } = await import("./corePort");
    const pending = coreBulk("get_graph", 0);
    // Let the request reach the port before the replacement arrives.
    await Promise.resolve();
    expect(stalled.sent).toHaveLength(1);
    const replacement = echoPort();
    win.deliver(replacement as unknown as MessagePort);

    await expect(pending).rejects.toThrow(/restarted/);
    expect(stalled.closed).toBe(true);
  });

  it("rejects with the message carried by an error frame", async () => {
    const win = new FakeWindow();
    const port = new FakePort((request) => {
      const frame = decodeFrame(request);
      return encodeFrame(
        FrameKind.Error,
        frame.requestId,
        frame.generation,
        new TextEncoder().encode("no vault"),
      );
    });
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);

    // Dynamic import is the point: each case needs a fresh module instance
    // because the port connection is module-scoped state.
    const { coreBulk } = await import("./corePort");
    await expect(coreBulk("get_vault_tree", 0)).rejects.toThrow("no vault");
  });

  it("posts the ready signal once per connection attempt", async () => {
    const win = new FakeWindow();
    win.queuePort(echoPort() as unknown as MessagePort);
    vi.stubGlobal("window", win);

    // Dynamic import is the point: each case needs a fresh module instance
    // because the port connection is module-scoped state.
    const { coreBulk } = await import("./corePort");
    await coreBulk("get_vault_tree", 0);
    const readySignals = win.posted.filter(
      (entry) => (entry as { data: unknown }).data === "basalt:core-ready",
    );
    expect(readySignals).toHaveLength(1);
  });

  it("serves a request queued after close on the replacement port", async () => {
    const win = new FakeWindow();
    const first = echoPort();
    win.queuePort(first as unknown as MessagePort);
    vi.stubGlobal("window", win);

    // Dynamic import is the point: each case needs a fresh module instance
    // because the port connection is module-scoped state.
    const { coreBulk } = await import("./corePort");
    const generation = await import("./generation");
    await coreBulk("get_vault_tree", 0);
    first.close();

    // Queued between the close and the respawn: no port is active, so this
    // caller waits for the replacement instead of failing on the dead one.
    const queued = coreBulk("get_graph", 0);
    const replacement = echoPort();
    win.deliver(replacement as unknown as MessagePort);

    await expect(queued).resolves.toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(replacement.sent).toHaveLength(1);
    expect(decodeFrame(replacement.sent[0]).generation).toBe(1);
    expect(generation.snapshotGeneration()).toBe(1);
  });

  it("preserves stale-generation rejection when a vault switch occurs while waiting for respawn", async () => {
    const win = new FakeWindow();
    const first = echoPort();
    win.queuePort(first as unknown as MessagePort);
    vi.stubGlobal("window", win);

    const { coreBulk } = await import("./corePort");
    const generation = await import("./generation");
    await coreBulk("get_vault_tree", 0);
    first.close();

    const queued = coreBulk("get_graph", 0);
    // Simulate a vault switch advancing the generation before the port respawns.
    generation.advanceGeneration();
    const replacement = echoPort();
    win.deliver(replacement as unknown as MessagePort);

    await expect(queued).rejects.toMatchObject({
      code: "stale_generation",
      expected: 2,
      received: 1,
    });
  });

  it("rejects a response delivered after the generation advances", async () => {
    const win = new FakeWindow();
    const port = new FakePort(null);
    win.queuePort(port as unknown as MessagePort);
    vi.stubGlobal("window", win);

    // Dynamic import is the point: each case needs a fresh module instance
    // because the generation and port connection are module-scoped state.
    const { coreBulk } = await import("./corePort");
    const { adoptGeneration, advanceGeneration } = await import("./generation");
    adoptGeneration(3);
    const read = coreBulk("get_vault_tree", 3);
    await Promise.resolve();
    advanceGeneration();
    port.onmessage?.({
      data: encodeFrame(
        FrameKind.Response,
        decodeFrame(port.sent[0]).requestId,
        3,
        new Uint8Array([1, 2, 3, 4]),
      ),
    });

    await expect(read).rejects.toMatchObject({
      code: "stale_generation",
      expected: 4,
      received: 3,
    });
  });

  it("advances the generation when the core process is replaced", async () => {
    const win = new FakeWindow();
    const first = new FakePort(null);
    win.queuePort(first as unknown as MessagePort);
    vi.stubGlobal("window", win);

    // Dynamic import is the point: each case needs a fresh module instance
    // because the generation and port connection are module-scoped state.
    const { coreBulk } = await import("./corePort");
    const generation = await import("./generation");
    generation.adoptGeneration(2);

    const inFlight = coreBulk("get_vault_tree", 2);
    await Promise.resolve();
    expect(first.sent).toHaveLength(1);

    const replacement = new FakePort(null);
    win.deliver(replacement as unknown as MessagePort);

    await expect(inFlight).rejects.toMatchObject({ code: "core_restarted" });
    expect(generation.snapshotGeneration()).toBe(3);

    // Bytes from the dead process carry the old epoch and are refused even
    // though the request they answer was dispatched before the replacement.
    const next = coreBulk("get_graph", generation.snapshotGeneration());
    await Promise.resolve();
    await Promise.resolve();
    const request = decodeFrame(replacement.sent[0]);
    replacement.onmessage?.({
      data: encodeFrame(
        FrameKind.Response,
        request.requestId,
        2,
        new Uint8Array([1]),
      ),
    });

    await expect(next).rejects.toMatchObject({
      code: "stale_generation",
      expected: 3,
      received: 2,
    });
  });
});
