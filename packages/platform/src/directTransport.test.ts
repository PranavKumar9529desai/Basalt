import { describe, expect, it, vi } from "vitest";
import {
  bulkEndpoints,
  byteEndpoints,
  hostCommandEndpoints,
  queryEndpoints,
} from "./generated/endpoint-table";
import {
  createDirectTransport,
  type DirectPortLike,
  type HostAdapterLike,
} from "./directTransport";
import {
  answerDirectRequest,
  decodeDirectFrame,
  DIRECT_FRAME_HAS_BINARY,
  DirectFrameKind,
  encodeDirectError,
  encodeDirectEvent,
  encodeDirectFrame,
  encodeDirectRequest,
  encodeDirectResponse,
  type DirectCoreSurface,
} from "./wire/directFrame";

const METADATA_BUNDLE = {
  path: "b.md",
  rev: "abc123",
  generation: 1,
  revision: 7,
  outline: { headings: ["Head B"], blocks: [] },
  headings: [{ text: "Head B", level: 1, line: 4 }],
  frontmatter: { title: { type: "text", value: "Bee" } },
  backlinks: [{ path: "a.md", name: "a.md", mentions: [] }],
};

class FakeSurface implements DirectCoreSurface {
  readonly coded: Array<[string, Record<string, unknown>]> = [];
  readonly binary: Array<[string, Record<string, unknown>]> = [];
  readonly byteCalls: Array<[string, Record<string, unknown>]> = [];
  receivedBytes: Uint8Array | null = null;

  async invokeCoded(
    command: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    this.coded.push([command, args]);
    if (command === "get_metadata_bundle") {
      return { ok: true, value: METADATA_BUNDLE };
    }
    return { ok: true, value: { command, args } };
  }

  async invokeBinary(
    command: string,
    args: Record<string, unknown>,
  ): Promise<Uint8Array> {
    this.binary.push([command, args]);
    return new TextEncoder().encode(`bytes:${command}`);
  }

  async invokeBytesCoded(
    command: string,
    args: Record<string, unknown>,
    bytes: Uint8Array,
  ): Promise<unknown> {
    this.receivedBytes = new Uint8Array(bytes);
    this.byteCalls.push([command, args]);
    if (command === "save_note_with_rev" && args.expected_rev === "stale") {
      return {
        ok: false,
        error: { code: "conflict", message: "note changed on disk" },
      };
    }
    return {
      ok: true,
      value: { command, args, byteLength: bytes.byteLength },
    };
  }
}

/** Port that answers through the real core-side frame handler. */
class LoopbackPort implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  stall = false;

  constructor(private readonly surface: FakeSurface) {}

  postMessage(data: Uint8Array): void {
    if (this.stall) return;
    void answerDirectRequest(data, this.surface, {
      binaryCommands: new Set(bulkEndpoints),
    }).then((reply) => this.onmessage?.({ data: reply }));
  }

  start(): void {}

  close(): void {
    this.onclose?.(undefined);
  }
}

/** Port the test drives by hand (deadlines, aborts, garbage frames). */
class ManualPort implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  readonly sent: Uint8Array[] = [];

  postMessage(data: Uint8Array): void {
    this.sent.push(data);
  }

  start(): void {}

  close(): void {
    this.onclose?.(undefined);
  }

  replyLast(
    value: unknown,
    identity?: { coreInstanceId?: number; vaultEpoch?: number },
  ): void {
    const frame = decodeDirectFrame(this.sent[this.sent.length - 1]);
    this.onmessage?.({
      data: encodeDirectResponse(
        frame.requestId,
        identity?.coreInstanceId ?? frame.coreInstanceId,
        identity?.vaultEpoch ?? frame.vaultEpoch,
        value,
      ),
    });
  }
}

class FakeHost implements HostAdapterLike {
  readonly calls: Array<[string, unknown]> = [];
  throwSync = false;

  request(endpoint: string, args?: Record<string, unknown>): Promise<unknown> {
    this.calls.push([endpoint, args]);
    if (this.throwSync) {
      throw new Error("host exploded synchronously");
    }
    return Promise.resolve({ endpoint, args });
  }
}

describe("direct transport routing", () => {
  it("serves every query command over the direct port", async () => {
    const surface = new FakeSurface();
    const host = new FakeHost();
    const transport = createDirectTransport({
      port: new LoopbackPort(surface),
      host,
    });

    for (const command of queryEndpoints) {
      const outcome = await transport.send(command, { probe: command });
      expect(outcome.ok, command).toBe(true);
      if (outcome.ok && command === "get_metadata_bundle") {
        expect(outcome.value).toMatchObject({ path: "b.md" });
      } else if (outcome.ok) {
        expect(outcome.value).toMatchObject({ command });
      }
    }
    expect(surface.coded.map(([command]) => command)).toEqual([
      ...queryEndpoints,
    ]);
    expect(host.calls).toEqual([]);
  });

  it("serves every bulk command as raw bytes over the direct port", async () => {
    const surface = new FakeSurface();
    const transport = createDirectTransport({
      port: new LoopbackPort(surface),
    });

    for (const command of bulkEndpoints) {
      const outcome = await transport.sendBinary(command, { probe: command });
      expect(outcome.ok, command).toBe(true);
      if (outcome.ok) {
        expect(new TextDecoder().decode(outcome.value)).toBe(
          `bytes:${command}`,
        );
      }
    }
    expect(surface.binary.map(([command]) => command)).toEqual([
      ...bulkEndpoints,
    ]);
  });

  it("serves every host command through the host adapter, never the port", async () => {
    const surface = new FakeSurface();
    const host = new FakeHost();
    const transport = createDirectTransport({
      port: new LoopbackPort(surface),
      host,
    });

    for (const command of hostCommandEndpoints) {
      const outcome = await transport.send(command, { probe: command });
      expect(outcome.ok, command).toBe(true);
    }
    expect(host.calls.map(([command]) => command)).toEqual([
      ...hostCommandEndpoints,
    ]);
    expect(surface.coded).toEqual([]);
  });

  it("rejects an unknown command locally with a code", async () => {
    const surface = new FakeSurface();
    const transport = createDirectTransport({
      port: new LoopbackPort(surface),
    });

    const outcome = await transport.send("definitely_not_a_command", {});

    expect(outcome).toMatchObject({
      ok: false,
      error: { code: "unknown_command", endpoint: "definitely_not_a_command" },
    });
    expect(surface.coded).toEqual([]);
  });

  it("surfaces a conflict as a code, not a string prefix", async () => {
    const transport = createDirectTransport({
      port: new LoopbackPort(new FakeSurface()),
    });

    const outcome = await transport.sendBytes(
      "save_note_with_rev",
      { path: "a.md", expected_rev: "stale" },
      new TextEncoder().encode("stale\n"),
    );

    expect(outcome).toMatchObject({
      ok: false,
      error: {
        code: "conflict",
        endpoint: "save_note_with_rev",
        message: "note changed on disk",
      },
    });
    if (!outcome.ok) expect(outcome.error.message).not.toContain("CONFLICT:");
  });

  it("returns the metadata bundle through the direct port", async () => {
    const transport = createDirectTransport({
      port: new LoopbackPort(new FakeSurface()),
    });

    const outcome = await transport.send("get_metadata_bundle", {
      path: "b.md",
    });

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const bundle = outcome.value as typeof METADATA_BUNDLE;
      expect(bundle.outline.headings).toEqual(["Head B"]);
      expect(bundle.headings).toEqual([{ text: "Head B", level: 1, line: 4 }]);
      expect(bundle.frontmatter).toMatchObject({
        title: { type: "text", value: "Bee" },
      });
      expect(bundle.backlinks.map((row) => row.path)).toEqual(["a.md"]);
    }
  });

  it("serves every byte-input endpoint over the raw byte route", async () => {
    const surface = new FakeSurface();
    const transport = createDirectTransport({
      port: new LoopbackPort(surface),
    });

    for (const command of byteEndpoints) {
      const outcome = await transport.sendBytes(
        command,
        { probe: command },
        new TextEncoder().encode(command),
      );
      expect(outcome.ok, command).toBe(true);
    }
    expect(surface.byteCalls.map(([command]) => command)).toEqual([
      ...byteEndpoints,
    ]);
    expect(surface.coded).toEqual([]);
  });

  it("moves attachment bytes raw in both directions of the seam", async () => {
    const surface = new FakeSurface();
    const transport = createDirectTransport({
      port: new LoopbackPort(surface),
    });
    const bytes = new Uint8Array([0, 1, 255, 254, 10]);

    const outcome = await transport.sendBytes(
      "save_attachment_bytes",
      { name: "pic.png", note_path: "a.md" },
      bytes,
    );

    expect(outcome.ok).toBe(true);
    expect(surface.receivedBytes).toEqual(bytes);
    if (outcome.ok) {
      expect(outcome.value).toMatchObject({ byteLength: bytes.byteLength });
    }
  });

  it("routes an empty attachment through the byte route", async () => {
    const surface = new FakeSurface();
    const transport = createDirectTransport({
      port: new LoopbackPort(surface),
    });

    const outcome = await transport.sendBytes(
      "save_attachment_bytes",
      { name: "empty.bin" },
      new Uint8Array(0),
    );

    expect(outcome.ok).toBe(true);
    expect(surface.receivedBytes).toEqual(new Uint8Array(0));
    expect(surface.coded).toEqual([]);
    if (outcome.ok) {
      expect(outcome.value).toMatchObject({
        command: "save_attachment_bytes",
        byteLength: 0,
      });
    }
  });
});

describe("direct transport deadlines and shutdown", () => {
  it("enforces the per-request deadline", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const outcome = await transport.send("boot", {}, { timeoutMs: 25 });

    expect(outcome).toMatchObject({
      ok: false,
      error: { code: "timeout", endpoint: "boot" },
    });
    expect(transport.pendingCount).toBe(0);
  });

  it("settles aborted requests with the aborted code", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });
    const controller = new AbortController();

    const pending = transport.send("boot", {}, { signal: controller.signal });
    controller.abort();
    const outcome = await pending;

    expect(outcome).toMatchObject({ ok: false, error: { code: "aborted" } });
    expect(transport.pendingCount).toBe(0);
  });

  it("rejects pending requests on shutdown and refuses later sends", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    transport.shutdown();
    const outcome = await pending;

    expect(outcome).toMatchObject({
      ok: false,
      error: { code: "shutdown", endpoint: "boot" },
    });
    expect(transport.pendingCount).toBe(0);
    await expect(transport.send("boot", {})).resolves.toMatchObject({
      ok: false,
      error: { code: "shutdown" },
    });
  });

  it("settles an in-flight host request on shutdown", async () => {
    let releaseHost: ((value: unknown) => void) | null = null;
    const host: HostAdapterLike = {
      request: () =>
        new Promise<unknown>((resolve) => {
          releaseHost = resolve;
        }),
    };
    const transport = createDirectTransport({ host });
    const hostCommand = hostCommandEndpoints[0];
    expect(hostCommand).toBeTruthy();

    const pending = transport.send(hostCommand as string, {}, { timeoutMs: 0 });
    expect(transport.pendingCount).toBe(1);
    transport.shutdown();
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "shutdown", endpoint: hostCommand },
    });
    expect(transport.pendingCount).toBe(0);

    releaseHost?.({ late: true });
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "shutdown" },
    });
  });

  it("rejects prior pending work with core_restarted when the port is replaced", async () => {
    const first = new ManualPort();
    const transport = createDirectTransport({ port: first });
    const generationAtDispatch = transport.snapshotGeneration();

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    const replacement = new ManualPort();
    transport.attachPort(replacement);

    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "core_restarted", endpoint: "boot" },
    });
    expect(generationAtDispatch).toBe(0);
    expect(transport.snapshotGeneration()).toBe(0);
    expect(first.onmessage).toBeNull();
    expect(first.onclose).toBeNull();
    expect(transport.pendingCount).toBe(0);

    const next = transport.send("boot", {}, { timeoutMs: 0 });
    replacement.replyLast({ booted: true });
    await expect(next).resolves.toEqual({ ok: true, value: { booted: true } });
  });

  it("dispatches synchronous reset-consumer requests on the replacement port", async () => {
    const first = new ManualPort();
    const transport = createDirectTransport({ port: first });
    const boot = transport.send("boot", {}, { timeoutMs: 0 });
    first.replyLast({}, { coreInstanceId: 7, vaultEpoch: 2 });
    await expect(boot).resolves.toMatchObject({ ok: true });

    const sentToReplacement: Uint8Array[] = [];
    let started = false;
    let startedWhenReset = false;
    const replacement: DirectPortLike = {
      onmessage: null,
      onclose: null,
      postMessage(data) {
        sentToReplacement.push(data);
        const request = decodeDirectFrame(data);
        this.onmessage?.({
          data: encodeDirectResponse(
            request.requestId,
            request.coreInstanceId,
            request.vaultEpoch,
            { records: ["urgent"] },
          ),
        });
      },
      start() {
        started = true;
      },
    };
    const refreshes: Array<ReturnType<typeof transport.send>> = [];
    transport.onReset((reason) => {
      if (reason !== "core-respawn") return;
      startedWhenReset = started;
      refreshes.push(transport.send("get_tag_records", {}, { timeoutMs: 0 }));
    });

    transport.attachPort(replacement);

    expect(startedWhenReset).toBe(true);
    expect(sentToReplacement).toHaveLength(1);
    expect(first.sent).toHaveLength(1);
    expect(refreshes).toHaveLength(1);
    const request = decodeDirectFrame(sentToReplacement[0]);
    expect(request.coreInstanceId).toBe(0);
    expect(request.vaultEpoch).toBe(0);
    await expect(refreshes[0]).resolves.toEqual({
      ok: true,
      value: { records: ["urgent"] },
    });
  });

  it("rejects a reply echoing a superseded generation", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(port.sent[0]);
    transport.advanceGeneration();
    port.onmessage?.({
      data: encodeDirectResponse(
        frame.requestId,
        frame.coreInstanceId,
        frame.vaultEpoch,
        {},
      ),
    });

    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "stale_generation", endpoint: "boot" },
    });
  });

  it("rejects a current-generation reply to an old-generation request", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(port.sent[0]);
    transport.advanceGeneration();
    const current = transport.snapshotGeneration();
    expect(current).not.toBe(frame.vaultEpoch);
    port.onmessage?.({
      data: encodeDirectResponse(
        frame.requestId,
        frame.coreInstanceId,
        current,
        {},
      ),
    });

    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "stale_generation", endpoint: "boot" },
    });
  });

  it("settles pending requests as core_restarted and resets identity when the port closes", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });
    const resets: string[] = [];
    transport.onReset((reason) => resets.push(reason));

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    port.close();

    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "core_restarted", endpoint: "boot" },
    });
    expect(transport.snapshotGeneration()).toBe(0);
    expect(resets).toEqual(["core-respawn"]);
  });

  it("queues a send until the first port attaches when queueUntilPort is set", async () => {
    const transport = createDirectTransport({ queueUntilPort: true });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    expect(transport.pendingCount).toBe(1);
    const port = new ManualPort();
    transport.attachPort(port);
    await vi.waitFor(() => expect(port.sent).toHaveLength(1));

    port.replyLast({ booted: true });
    await expect(pending).resolves.toEqual({
      ok: true,
      value: { booted: true },
    });
    expect(transport.pendingCount).toBe(0);
  });

  it("times out a queued send that never gets a port", async () => {
    const transport = createDirectTransport({ queueUntilPort: true });

    await expect(
      transport.send("boot", {}, { timeoutMs: 25 }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: "timeout", endpoint: "boot" },
    });
    expect(transport.pendingCount).toBe(0);
  });

  it("ignores an undecodable inbound frame without failing pending work", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    port.onmessage?.({ data: new Uint8Array([1, 2, 3]) });
    expect(transport.droppedFrames).toBe(1);
    expect(transport.pendingCount).toBe(1);

    port.replyLast({ booted: true });
    await expect(pending).resolves.toEqual({
      ok: true,
      value: { booted: true },
    });
  });

  it("settles the pending caller when a corrupt frame still carries its header", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(port.sent[0]);
    port.onmessage?.({
      data: encodeDirectFrame(
        DirectFrameKind.Response,
        frame.requestId,
        frame.coreInstanceId,
        frame.vaultEpoch,
        new TextEncoder().encode("{not json"),
      ),
    });

    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_frame", endpoint: "boot" },
    });
    expect(transport.pendingCount).toBe(0);
    expect(transport.droppedFrames).toBe(0);
  });

  it("refuses a stale-generation reply", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(port.sent[0]);
    port.onmessage?.({
      data: encodeDirectResponse(
        frame.requestId,
        frame.coreInstanceId,
        frame.vaultEpoch + 9,
        {},
      ),
    });

    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "stale_generation", endpoint: "boot" },
    });
  });

  it("settles a bogus-kind frame as invalid_frame instead of hanging to the deadline", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(port.sent[0]);
    const bogus = encodeDirectResponse(
      frame.requestId,
      frame.coreInstanceId,
      frame.vaultEpoch,
      {},
    );
    bogus[5] = 99;
    port.onmessage?.({ data: bogus });

    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "invalid_frame", endpoint: "boot" },
    });
    expect(transport.pendingCount).toBe(0);
    expect(transport.droppedFrames).toBe(0);
  });

  it("settles a corrupt frame from a stale generation as stale_generation", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(port.sent[0]);
    port.onmessage?.({
      data: encodeDirectFrame(
        DirectFrameKind.Response,
        frame.requestId,
        frame.coreInstanceId,
        frame.vaultEpoch + 9,
        new TextEncoder().encode("{not json"),
      ),
    });

    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "stale_generation", endpoint: "boot" },
    });
    expect(transport.pendingCount).toBe(0);
  });

  it("settles a synchronously throwing host adapter as a coded outcome, never a rejection", async () => {
    const host = new FakeHost();
    host.throwSync = true;
    const transport = createDirectTransport({ host });
    const hostCommand = hostCommandEndpoints[0] as string;

    const outcome = await transport.send(hostCommand, {}, { timeoutMs: 0 });

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.code).toBe("internal");
      expect(outcome.error.endpoint).toBe(hostCommand);
      expect(outcome.error.message).toContain("host exploded synchronously");
    }
  });

  it("bounds a queued request by one absolute deadline from entry", async () => {
    vi.useFakeTimers();
    try {
      const transport = createDirectTransport({ queueUntilPort: true });
      const pending = transport.send("boot", {}, { timeoutMs: 1000 });
      let settled = false;
      void pending.then(() => {
        settled = true;
      });

      await vi.advanceTimersByTimeAsync(600);
      const port = new ManualPort();
      transport.attachPort(port);
      await vi.advanceTimersByTimeAsync(0);
      expect(port.sent).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(399);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toMatchObject({
        ok: false,
        error: { code: "timeout", endpoint: "boot" },
      });
      expect(settled).toBe(true);
      expect(transport.pendingCount).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("collapses an unknown wire error code to internal, preserving the raw code", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(port.sent[0]);
    port.onmessage?.({
      data: encodeDirectError(
        frame.requestId,
        frame.coreInstanceId,
        frame.vaultEpoch,
        "bogus_code_xyz",
        "weird failure",
      ),
    });

    const outcome = await pending;
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.code).toBe("internal");
      expect(outcome.error.message).toContain("bogus_code_xyz");
      expect(outcome.error.message).toContain("weird failure");
    }
  });

  it("passes the core superseded wire code through unchanged", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("search_content", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(port.sent[0]);
    port.onmessage?.({
      data: encodeDirectError(
        frame.requestId,
        frame.coreInstanceId,
        frame.vaultEpoch,
        "superseded",
        "superseded search_content query",
      ),
    });

    const outcome = await pending;
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.code).toBe("superseded");
      expect(outcome.error.message).toBe("superseded search_content query");
    }
  });

  it("counts a frame for an unknown request id as dropped without disturbing pending work", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    port.onmessage?.({
      data: encodeDirectResponse(9999, 0, transport.snapshotGeneration(), {}),
    });

    expect(transport.droppedFrames).toBe(1);
    expect(transport.pendingCount).toBe(1);

    // Event frames are ignored by the RPC pending map, leaving droppedFrames unchanged.
    port.onmessage?.({
      data: encodeDirectEvent(0, transport.snapshotGeneration(), "vault::stage", {
        stage: "ready",
      }),
    });
    expect(transport.droppedFrames).toBe(1);

    port.replyLast({ booted: true });
    await expect(pending).resolves.toEqual({
      ok: true,
      value: { booted: true },
    });
  });
});

describe("direct transport event frames and identity", () => {
  it("delivers subscribed event payloads without dropped request accounting", () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });
    const seen: unknown[] = [];
    const off = transport.onEvent("vault::stage", (payload) => seen.push(payload));

    port.onmessage?.({
      data: encodeDirectEvent(7, 2, "vault::stage", {
        generation: 1,
        stage: "ready",
      }),
    });

    expect(seen).toEqual([{ generation: 1, stage: "ready" }]);
    expect(transport.droppedFrames).toBe(0);
    expect(transport.snapshotGeneration()).toBe(2);

    off();
    port.onmessage?.({
      data: encodeDirectEvent(7, 2, "vault::stage", {
        generation: 1,
        stage: "ready",
      }),
    });
    expect(seen).toHaveLength(1);
    expect(transport.droppedFrames).toBe(0);
  });

  it("adopts the first event's identity before the first response", () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });
    const seen: unknown[] = [];
    transport.onEvent("vault://indexing-complete", (payload) =>
      seen.push(payload),
    );

    port.onmessage?.({
      data: encodeDirectEvent(9, 4, "vault://indexing-complete", {
        total: 2,
        duration_ms: 1,
      }),
    });
    void transport.send("get_clock_anchor", {}, { timeoutMs: 0 });
    const request = decodeDirectFrame(port.sent[0]);

    expect(seen).toEqual([{ total: 2, duration_ms: 1 }]);
    expect(request.coreInstanceId).toBe(9);
    expect(request.vaultEpoch).toBe(4);
    expect(transport.snapshotGeneration()).toBe(4);
  });

  it("accepts a bootstrap reply after an event established the identity in flight", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });
    const boot = transport.send("boot", {}, { timeoutMs: 0 });

    port.onmessage?.({
      data: encodeDirectEvent(9, 4, "vault::stage", {
        generation: 1,
        stage: "ready",
      }),
    });
    port.replyLast({ vault_path: "/v" }, { coreInstanceId: 9, vaultEpoch: 4 });

    await expect(boot).resolves.toEqual({
      ok: true,
      value: { vault_path: "/v" },
    });
    expect(transport.snapshotGeneration()).toBe(4);
  });

  it("accepts a set_vault reply when the new-epoch event arrives first", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });
    const boot = transport.send("boot", {}, { timeoutMs: 0 });
    port.replyLast({ vault_path: "/v" }, { coreInstanceId: 7, vaultEpoch: 2 });
    await expect(boot).resolves.toMatchObject({ ok: true });

    const switchPromise = transport.send(
      "set_vault",
      { path: "/other" },
      { timeoutMs: 0 },
    );
    port.onmessage?.({
      data: encodeDirectEvent(7, 3, "vault::stage", {
        generation: 2,
        stage: "ready",
      }),
    });
    port.replyLast(
      { vault_path: "/other" },
      { coreInstanceId: 7, vaultEpoch: 3 },
    );

    await expect(switchPromise).resolves.toMatchObject({ ok: true });
    expect(transport.snapshotGeneration()).toBe(3);
  });

  it("rejects stale events and accepts a higher epoch before set_vault's reply", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });
    const seen: string[] = [];
    transport.onEvent<{ stage: string }>("vault::stage", (payload) =>
      seen.push(payload.stage),
    );

    const first = transport.send("get_clock_anchor", {}, { timeoutMs: 0 });
    port.replyLast({ ok: true }, { coreInstanceId: 7, vaultEpoch: 2 });
    await expect(first).resolves.toMatchObject({ ok: true });

    // Old epoch and foreign core instance are fenced.
    port.onmessage?.({
      data: encodeDirectEvent(7, 1, "vault::stage", { stage: "old" }),
    });
    port.onmessage?.({
      data: encodeDirectEvent(8, 2, "vault::stage", { stage: "foreign" }),
    });
    expect(seen).toEqual([]);
    expect(transport.droppedFrames).toBe(0);

    // New epoch event arriving before the set_vault response is accepted and
    // advances the transport pair.
    port.onmessage?.({
      data: encodeDirectEvent(7, 3, "vault::stage", { stage: "new" }),
    });
    expect(seen).toEqual(["new"]);
    expect(transport.snapshotGeneration()).toBe(3);

    void transport.send("get_clock_anchor", {}, { timeoutMs: 0 });
    const next = decodeDirectFrame(port.sent[port.sent.length - 1]);
    expect(next.coreInstanceId).toBe(7);
    expect(next.vaultEpoch).toBe(3);
  });

  it("crosses the vault epoch in one set_vault response and adopts the current pair", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const boot = transport.send("boot", {}, { timeoutMs: 0 });
    port.replyLast({ vault_path: "/v" }, { coreInstanceId: 7, vaultEpoch: 2 });
    await expect(boot).resolves.toMatchObject({ ok: true });
    expect(transport.snapshotGeneration()).toBe(2);

    const switchPromise = transport.send(
      "set_vault",
      { path: "/other" },
      { timeoutMs: 0 },
    );
    const switchFrame = decodeDirectFrame(
      port.sent[port.sent.length - 1],
    );
    expect(switchFrame.coreInstanceId).toBe(7);
    expect(switchFrame.vaultEpoch).toBe(2);
    port.replyLast({ vault_path: "/other" }, { coreInstanceId: 7, vaultEpoch: 3 });
    await expect(switchPromise).resolves.toMatchObject({ ok: true });
    expect(transport.snapshotGeneration()).toBe(3);

    void transport.send("get_clock_anchor", {}, { timeoutMs: 0 });
    const next = decodeDirectFrame(port.sent[port.sent.length - 1]);
    expect(next.coreInstanceId).toBe(7);
    expect(next.vaultEpoch).toBe(3);
  });

  it("crosses the vault epoch in one clear_vault response and rejects old-epoch traffic", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });
    const seen: string[] = [];
    transport.onReset((reason) => seen.push(reason));

    const boot = transport.send("boot", {}, { timeoutMs: 0 });
    port.replyLast({ vault_path: "/v" }, { coreInstanceId: 7, vaultEpoch: 2 });
    await expect(boot).resolves.toMatchObject({ ok: true });
    expect(transport.snapshotGeneration()).toBe(2);

    const clearPromise = transport.send("clear_vault", {}, { timeoutMs: 0 });
    const clearFrame = decodeDirectFrame(port.sent[port.sent.length - 1]);
    expect(clearFrame.coreInstanceId).toBe(7);
    expect(clearFrame.vaultEpoch).toBe(2);
    // The lifecycle/null-epoch transition can arrive before the reply and is
    // accepted by the handshake fence.
    port.onmessage?.({
      data: encodeDirectEvent(7, 3, "vault:reset", { reason: "vault-close" }),
    });
    expect(seen).toEqual(["vault-close"]);
    port.replyLast(
      { success: true },
      { coreInstanceId: 7, vaultEpoch: 3 },
    );
    await expect(clearPromise).resolves.toMatchObject({ ok: true });
    expect(transport.snapshotGeneration()).toBe(3);

    const next = transport.send("get_clock_anchor", {}, { timeoutMs: 0 });
    const nextFrame = decodeDirectFrame(port.sent[port.sent.length - 1]);
    expect(nextFrame.coreInstanceId).toBe(7);
    expect(nextFrame.vaultEpoch).toBe(3);
    port.replyLast({}, { coreInstanceId: 7, vaultEpoch: 2 });
    await expect(next).resolves.toMatchObject({
      ok: false,
      error: { code: "stale_generation", endpoint: "get_clock_anchor" },
    });
  });

  it("rejects a stale ordinary reply after identity establishment", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const boot = transport.send("boot", {}, { timeoutMs: 0 });
    port.replyLast({}, { coreInstanceId: 7, vaultEpoch: 2 });
    await expect(boot).resolves.toMatchObject({ ok: true });

    const pending = transport.send("get_clock_anchor", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(port.sent[port.sent.length - 1]);
    port.onmessage?.({
      data: encodeDirectResponse(
        frame.requestId,
        6,
        2,
        {},
      ),
    });
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "stale_generation", endpoint: "get_clock_anchor" },
    });
  });

  it("notifies reset on vault:reset overflow frames", () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });
    const reasons: string[] = [];
    const topics: unknown[] = [];
    transport.onReset((reason) => reasons.push(reason));
    transport.onEvent("vault:reset", (payload) => topics.push(payload));

    port.onmessage?.({
      data: encodeDirectEvent(7, 2, "vault:reset", {
        reason: "event-overflow",
      }),
    });

    expect(reasons).toEqual(["event-overflow"]);
    expect(topics).toEqual([{ reason: "event-overflow" }]);
    expect(transport.droppedFrames).toBe(0);
  });

  it("accepts concurrent zero-identity replies after the first reply adopts identity", async () => {
    const first = new ManualPort();
    const transport = createDirectTransport({ port: first });
    const boot = transport.send("boot", {}, { timeoutMs: 0 });
    first.replyLast({}, { coreInstanceId: 7, vaultEpoch: 2 });
    await expect(boot).resolves.toMatchObject({ ok: true });

    const replacement = new ManualPort();
    transport.attachPort(replacement);

    const clock = transport.send("get_clock_anchor", {}, { timeoutMs: 0 });
    const tags = transport.send("get_tag_records", {}, { timeoutMs: 0 });
    const frames = replacement.sent.map((frame) => decodeDirectFrame(frame));
    expect(frames).toHaveLength(2);
    expect(
      frames.map((frame) => [frame.coreInstanceId, frame.vaultEpoch]),
    ).toEqual([
      [0, 0],
      [0, 0],
    ]);

    replacement.onmessage?.({
      data: encodeDirectResponse(frames[0].requestId, 9, 3, { anchor: "a" }),
    });
    replacement.onmessage?.({
      data: encodeDirectResponse(frames[1].requestId, 9, 3, { records: [] }),
    });

    await expect(clock).resolves.toEqual({ ok: true, value: { anchor: "a" } });
    await expect(tags).resolves.toEqual({ ok: true, value: { records: [] } });
    expect(transport.snapshotGeneration()).toBe(3);
    expect(transport.pendingCount).toBe(0);
  });

  it("rejects a stale reply after another concurrent reply adopted identity", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });

    const boot = transport.send("boot", {}, { timeoutMs: 0 });
    const clock = transport.send("get_clock_anchor", {}, { timeoutMs: 0 });
    const frames = port.sent.map((frame) => decodeDirectFrame(frame));
    expect(
      frames.map((frame) => [frame.coreInstanceId, frame.vaultEpoch]),
    ).toEqual([
      [0, 0],
      [0, 0],
    ]);

    port.onmessage?.({
      data: encodeDirectResponse(frames[0].requestId, 9, 3, { booted: true }),
    });
    await expect(boot).resolves.toEqual({
      ok: true,
      value: { booted: true },
    });

    port.onmessage?.({
      data: encodeDirectResponse(frames[1].requestId, 8, 3, {}),
    });
    await expect(clock).resolves.toMatchObject({
      ok: false,
      error: { code: "stale_generation", endpoint: "get_clock_anchor" },
    });
    expect(transport.snapshotGeneration()).toBe(3);
    expect(transport.pendingCount).toBe(0);
  });

  it("resets identity on HMR port replacement and adopts the new core id", async () => {
    const first = new ManualPort();
    const transport = createDirectTransport({ port: first });
    const resets: string[] = [];
    transport.onReset((reason) => resets.push(reason));
    const seen: unknown[] = [];
    transport.onEvent("vault::stage", (payload) => seen.push(payload));

    const boot = transport.send("boot", {}, { timeoutMs: 0 });
    first.replyLast({}, { coreInstanceId: 7, vaultEpoch: 2 });
    await expect(boot).resolves.toMatchObject({ ok: true });

    const replacement = new ManualPort();
    transport.attachPort(replacement);
    expect(resets).toEqual(["core-respawn"]);
    expect(first.onmessage).toBeNull();
    expect(first.onclose).toBeNull();
    expect(transport.snapshotGeneration()).toBe(0);

    replacement.onmessage?.({
      data: encodeDirectEvent(8, 1, "vault::stage", {
        generation: 1,
        stage: "ready",
      }),
    });
    expect(seen).toEqual([{ generation: 1, stage: "ready" }]);
    expect(transport.snapshotGeneration()).toBe(1);

    const next = transport.send("get_clock_anchor", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(replacement.sent[replacement.sent.length - 1]);
    expect(frame.coreInstanceId).toBe(8);
    expect(frame.vaultEpoch).toBe(1);
    replacement.replyLast({ ok: true });
    await expect(next).resolves.toMatchObject({ ok: true });
  });
});

describe("direct frame answering", () => {
  it("replies with a coded error frame to an undecodable request", async () => {
    const surface = new FakeSurface();

    const reply = await answerDirectRequest(new Uint8Array([9, 9, 9]), surface);
    const decoded = decodeDirectFrame(reply);
    expect(decoded.kind).toBe(DirectFrameKind.Error);
    expect(decoded.json).toMatchObject({ code: "invalid_frame" });

    const bogusJson = encodeDirectFrame(
      DirectFrameKind.Request,
      41,
      2,
      3,
      new TextEncoder().encode("{not json"),
    );
    const salvaged = await answerDirectRequest(bogusJson, surface);
    const salvagedDecoded = decodeDirectFrame(salvaged);
    expect(salvagedDecoded.requestId).toBe(41);
    expect(salvagedDecoded.coreInstanceId).toBe(2);
    expect(salvagedDecoded.vaultEpoch).toBe(3);
    expect(salvagedDecoded.json).toMatchObject({ code: "invalid_frame" });
  });

  it("round-trips a request frame through the answerer", async () => {
    const surface = new FakeSurface();
    const request = encodeDirectRequest(7, "boot", { probe: 1 }, 5, 2);
    const reply = await answerDirectRequest(request, surface);
    const decoded = decodeDirectFrame(reply);
    expect(decoded.kind).toBe(DirectFrameKind.Response);
    expect(decoded.requestId).toBe(7);
    expect(decoded.coreInstanceId).toBe(5);
    expect(decoded.vaultEpoch).toBe(2);
    expect(decoded.json).toMatchObject({ command: "boot", args: { probe: 1 } });
  });

  it("encodes bulk binary replies with zero JSON bytes", async () => {
    const surface = new FakeSurface();
    const request = encodeDirectRequest(11, "get_vault_tree", {}, 5, 2);
    const reply = await answerDirectRequest(request, surface, {
      binaryCommands: new Set(["get_vault_tree"]),
    });
    const decoded = decodeDirectFrame(reply);
    expect(decoded.kind).toBe(DirectFrameKind.Response);
    expect(decoded.flags).toBe(DIRECT_FRAME_HAS_BINARY);
    expect(decoded.json).toBeNull();
    expect(new TextDecoder().decode(decoded.binary)).toBe("bytes:get_vault_tree");
  });

  it("carries a coded error from the surface into the error frame", async () => {
    const surface = new FakeSurface();
    const request = encodeDirectRequest(
      8,
      "save_note_with_rev",
      { path: "a.md", expected_rev: "stale" },
      5,
      2,
      new TextEncoder().encode("stale\n"),
    );
    const reply = await answerDirectRequest(request, surface, {
      byteCommands: new Set(["save_note_with_rev"]),
    });
    const decoded = decodeDirectFrame(reply);
    expect(decoded.json).toEqual({
      code: "conflict",
      message: "note changed on disk",
    });
  });

  it("replies with a coded direct error to garbage reaching the core port", async () => {
    const surface = new FakeSurface();

    const shortDecoded = decodeDirectFrame(
      await answerDirectRequest(new Uint8Array([1, 2, 3]), surface),
    );
    expect(shortDecoded.kind).toBe(DirectFrameKind.Error);
    expect(shortDecoded.json).toMatchObject({ code: "invalid_frame" });

    const wrongVersion = encodeDirectRequest(17, "boot", {}, 5, 3);
    wrongVersion[4] = 99;
    const versionedDecoded = decodeDirectFrame(
      await answerDirectRequest(wrongVersion, surface),
    );
    expect(versionedDecoded.kind).toBe(DirectFrameKind.Error);
    expect(versionedDecoded.requestId).toBe(17);
    expect(versionedDecoded.coreInstanceId).toBe(5);
    expect(versionedDecoded.vaultEpoch).toBe(3);
    expect(versionedDecoded.json).toMatchObject({ code: "invalid_frame" });

    const wrongMagic = encodeDirectRequest(18, "boot", {}, 5, 3);
    wrongMagic[0] = 0;
    const magicDecoded = decodeDirectFrame(
      await answerDirectRequest(wrongMagic, surface),
    );
    expect(magicDecoded.kind).toBe(DirectFrameKind.Error);
    expect(magicDecoded.json).toMatchObject({ code: "invalid_frame" });
    expect(surface.coded).toEqual([]);
  });

  it("never leaves a renderer undecodable frame unmatched after shutdown", async () => {
    const port = new ManualPort();
    const transport = createDirectTransport({ port });
    const pending = transport.send("boot", {}, { timeoutMs: 0 });
    const frame = decodeDirectFrame(port.sent[0]);
    port.onmessage?.({
      data: encodeDirectError(
        frame.requestId,
        frame.coreInstanceId,
        frame.vaultEpoch,
        "internal",
        "boom",
      ),
    });
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { code: "internal", endpoint: "boot", message: "boom" },
    });
  });
});
