import { afterEach, describe, expect, it, vi } from "vitest";

import type { DirectPortLike } from "./directTransport";
import { expectSuccess, TransportCallError } from "./directTransport";
import { createBrowserTransport } from "./browserTransport";
import { createEndpointTables } from "./generated/host-commands";
import {
  answerDirectRequest,
  type DirectCoreSurface,
} from "./wire/directFrame";

class FakeSurface implements DirectCoreSurface {
  readonly coded: Array<[string, Record<string, unknown>]> = [];

  async invokeCoded(
    command: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    this.coded.push([command, args]);
    if (command === "open_note") return { ok: true, value: "# Hello\n" };
    return { ok: true, value: { command, args } };
  }

  async invokeBinary(): Promise<Uint8Array> {
    return new Uint8Array();
  }

  async invokeBytesCoded(
    command: string,
    args: Record<string, unknown>,
    _bytes: Uint8Array,
  ): Promise<unknown> {
    if (command === "save_note_with_rev" && args.expected_rev === "stale") {
      return {
        ok: false,
        error: { code: "conflict", message: "note changed on disk" },
      };
    }
    return { ok: true, value: { command, args } };
  }
}

/** Port that answers through the real core-side direct frame handler. */
class LoopbackPort implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  constructor(private readonly surface: FakeSurface) {}

  postMessage(data: Uint8Array): void {
    void answerDirectRequest(data, this.surface).then((reply) =>
      this.onmessage?.({ data: reply }),
    );
  }

  start(): void {}
}

/** Transferred-port stand-in: listener registry plus surface replies. */
class FakeMessagePort {
  private readonly listeners = new Set<(event: { data: unknown }) => void>();

  constructor(private readonly surface: FakeSurface) {}

  addEventListener(
    _type: string,
    listener: (event: { data: unknown }) => void,
  ): void {
    this.listeners.add(listener);
  }

  removeEventListener(
    _type: string,
    listener: (event: { data: unknown }) => void,
  ): void {
    this.listeners.delete(listener);
  }

  start(): void {}

  postMessage(data: Uint8Array): void {
    void answerDirectRequest(data, this.surface).then((reply) => {
      for (const listener of this.listeners) listener({ data: reply });
    });
  }
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
  vi.resetModules();
});

describe("platform browser transport factory", () => {
  it("creates independent instances with independent generations", () => {
    const first = createBrowserTransport();
    const second = createBrowserTransport();
    expect(first).not.toBe(second);
    first.advanceGeneration();
    expect(first.snapshotGeneration()).toBe(1);
    expect(second.snapshotGeneration()).toBe(0);
    first.shutdown();
    second.shutdown();
  });

  it("resolves a typed result over an attached loopback port", async () => {
    const surface = new FakeSurface();
    const transport = createBrowserTransport();
    transport.attachPort(new LoopbackPort(surface));

    const content = await expectSuccess(
      await createEndpointTables(transport).queries.open_note({
        path: "notes/a.md",
      }),
    );

    expect(content).toBe("# Hello\n");
    expect(surface.coded).toEqual([["open_note", { path: "notes/a.md" }]]);
  });

  it("surfaces a CAS conflict by code end-to-end, never as internal", async () => {
    const surface = new FakeSurface();
    const transport = createBrowserTransport();
    transport.attachPort(new LoopbackPort(surface));

    const failure = await createEndpointTables(transport)
      .bytes.save_note_with_rev(
        {
          path: "notes/a.md",
          expected_rev: "stale",
        },
        new TextEncoder().encode("draft"),
      )
      .then(expectSuccess)
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(failure).toBeInstanceOf(TransportCallError);
    const coded = failure as TransportCallError;
    expect(coded.code).toBe("conflict");
    expect(coded.endpoint).toBe("save_note_with_rev");
    expect(coded.message).toBe(
      "conflict (save_note_with_rev): note changed on disk",
    );
    expect(coded.message).not.toContain("CONFLICT:");
  });

  it("rejects an unknown command by code without reaching the port", async () => {
    const surface = new FakeSurface();
    const transport = createBrowserTransport();
    transport.attachPort(new LoopbackPort(surface));

    const failure = await transport
      .send("not_a_real_command", {})
      .then(expectSuccess)
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(failure).toBeInstanceOf(TransportCallError);
    expect((failure as TransportCallError).code).toBe("unknown_command");
    expect(surface.coded).toEqual([]);
  });

  it("routes host commands through the preload bridge, never the port", async () => {
    const surface = new FakeSurface();
    const transport = createBrowserTransport();
    transport.attachPort(new LoopbackPort(surface));
    const hostCalls: Array<[string, unknown]> = [];
    Object.defineProperty(globalThis, "window", {
      value: {
        basalt: {
          invoke: async (cmd: string, args?: Record<string, unknown>) => {
            hostCalls.push([cmd, args]);
            return { success: true };
          },
        },
        addEventListener: () => {},
        postMessage: () => {},
      },
      configurable: true,
      writable: true,
    });

    const result = await expectSuccess(
      await createEndpointTables(transport).hostCommands.host_trash_paths({
        paths: ["notes/a.md"],
      }),
    );

    expect(result).toEqual({ success: true });
    expect(hostCalls).toEqual([
      ["host_trash_paths", { paths: ["notes/a.md"] }],
    ]);
    expect(surface.coded).toEqual([]);
  });

  it("queues boot sends until the transferred port arrives", async () => {
    const surface = new FakeSurface();
    const windowListeners = new Map<string, Set<(event: never) => void>>();
    const posted: Array<[string, string]> = [];
    Object.defineProperty(globalThis, "window", {
      value: {
        basalt: { invoke: vi.fn(async () => null) },
        addEventListener: (type: string, listener: (event: never) => void) => {
          let set = windowListeners.get(type);
          if (!set) windowListeners.set(type, (set = new Set()));
          set.add(listener);
        },
        postMessage: (data: string, targetOrigin: string) => {
          posted.push([String(data), targetOrigin]);
        },
      },
      configurable: true,
      writable: true,
    });

    const transport = createBrowserTransport();
    const pending = createEndpointTables(transport)
      .queries.open_note({ path: "notes/a.md" })
      .then(expectSuccess);
    expect(posted).toEqual([["basalt:core-ready", "*"]]);

    const port = new FakeMessagePort(surface);
    for (const listener of windowListeners.get("message") ?? []) {
      listener({
        source: globalThis.window,
        data: "basalt:core-port",
        ports: [port],
      } as never);
    }

    await expect(pending).resolves.toBe("# Hello\n");
    expect(surface.coded).toEqual([["open_note", { path: "notes/a.md" }]]);
  });
});
