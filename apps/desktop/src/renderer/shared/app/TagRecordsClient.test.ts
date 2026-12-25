import { describe, expect, it, vi } from "vitest";
import type { DirectTransport, EndpointTables } from "@workspace/platform";
import type { TagRecord } from "../../features/tags/types";
import { TagRecordsClient } from "./TagRecordsClient";
import { createApp } from "./createApp";

function fakeEndpoints(
  rows: readonly TagRecord[],
  onSet?: (args: TagRecord) => Promise<TagRecord>,
): EndpointTables {
  return {
    queries: {
      get_tag_records: vi.fn(async () => ({ ok: true as const, value: rows })),
      set_tag_record: vi.fn(async (args: TagRecord) => ({
        ok: true as const,
        value: onSet ? await onSet(args) : args,
      })),
    },
  } as unknown as EndpointTables;
}

function fakeDirectTransport(): DirectTransport {
  return {
    send: vi.fn(async () => ({ ok: true as const, value: undefined })),
    sendBinary: vi.fn(async () => ({ ok: true as const, value: new Uint8Array() })),
    sendBytes: vi.fn(async () => ({ ok: true as const, value: undefined })),
    attachPort: () => {},
    shutdown: () => {},
    advanceGeneration: () => 0,
    adoptGeneration: () => {},
    snapshotGeneration: () => 0,
    pendingCount: 0,
    droppedFrames: 0,
  } as unknown as DirectTransport;
}

describe("TagRecordsClient", () => {
  it("binds endpoints for loadFromVault, setColor, and togglePinned", async () => {
    const client = new TagRecordsClient(
      fakeEndpoints([{ key: "ideas", color: "#ff0000", pinned: false }]),
    );

    await client.loadFromVault();
    expect(client.getSnapshot()).toEqual({
      ideas: { key: "ideas", color: "#ff0000", pinned: false },
    });

    await client.setColor("ideas", "#00ff00");
    expect(client.getSnapshot().ideas?.color).toBe("#00ff00");

    await client.togglePinned("ideas");
    expect(client.getSnapshot().ideas?.pinned).toBe(true);
  });

  it("clears state on dispose and fences stale in-flight results", async () => {
    let resolveLoad!: (res: { ok: true; value: readonly TagRecord[] }) => void;
    const loadPromise = new Promise<{ ok: true; value: readonly TagRecord[] }>(
      (resolve) => {
        resolveLoad = resolve;
      },
    );
    const endpoints = {
      queries: {
        get_tag_records: () => loadPromise,
        set_tag_record: async (args: TagRecord) => ({
          ok: true as const,
          value: args,
        }),
      },
    } as unknown as EndpointTables;

    const client = new TagRecordsClient(endpoints);
    const pending = client.loadFromVault();
    client.dispose();
    resolveLoad({
      ok: true,
      value: [{ key: "stale", color: "#111111", pinned: true }],
    });
    await pending;

    expect(client.getSnapshot()).toEqual({});
    expect(client.records.get()).toEqual({});
  });

  it("disposes tagRecords with the app lifecycle", async () => {
    const app = createApp({
      directTransport: fakeDirectTransport(),
      focusTarget: null,
      visibilityTarget: null,
      listen: async () => () => {},
    });

    await app.tagRecords.load(async () => [
      { key: "work", color: "#0000ff", pinned: true },
    ]);
    expect(app.tagRecords.getSnapshot().work?.color).toBe("#0000ff");

    app.dispose();
    expect(app.tagRecords.getSnapshot()).toEqual({});
  });
});
