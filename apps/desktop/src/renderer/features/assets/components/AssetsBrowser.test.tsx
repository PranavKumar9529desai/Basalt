import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { basename } from "@workspace/utils";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AssetInfo } from "../types";
import { AssetsBrowser } from "./AssetsBrowser";

function sampleAsset(path: string): AssetInfo {
  return {
    path,
    file_name: basename(path) || path,
    file_type: "image",
    mime_type: "image/png",
    size_bytes: 1024,
    content_hash: `hash-${path}`,
    width: null,
    height: null,
    embeds_by: ["note.md"],
    linked_by: [],
  };
}

const { fetchAssetsMock, fetchAssetAuditMock, getAssetsCall, getAuditCall } =
  vi.hoisted(() => ({
    fetchAssetsMock: vi.fn(),
    fetchAssetAuditMock: vi.fn(),
    getAssetsCall: vi.fn(),
    getAuditCall: vi.fn(),
  }));

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  const wrap =
    (fn: () => Promise<unknown>) =>
    async (..._args: unknown[]) => ({ ok: true, value: await fn() });
  return {
    ...original,
    // `useAssetsData` pulls through the platform singleton now.
    getDirectTransport: () => ({
      send: async (command: string) => {
        if (command === "get_assets") return wrap(getAssetsCall)();
        if (command === "get_asset_audit") return wrap(getAuditCall)();
        throw new Error(`unexpected direct command in test: ${command}`);
      },
      sendBinary: async () => ({ ok: true, value: new Uint8Array() }),
      sendBytes: async () => ({ ok: true, value: undefined }),
      attachPort: () => {},
      shutdown: () => {},
      pendingCount: 0,
      droppedFrames: 0,
    }),
    createEndpointTables: (transport: never) => ({
      ...original.createEndpointTables(transport),
      queries: {
        ...original.createEndpointTables(transport).queries,
      get_assets: wrap(getAssetsCall),
      get_asset_audit: wrap(getAuditCall),
      },
    }),
  };
});

vi.mock("../lib/assetIPC", () => ({
  fetchAssets: fetchAssetsMock,
  fetchAssetAudit: fetchAssetAuditMock,
  toAssetInfo: (row: unknown) => row,
  cleanupAssets: vi.fn(async () => undefined),
  reorganizeAssets: vi.fn(async () => undefined),
}));

// @tanstack/react-virtual measures the scroll element via offsetHeight /
// offsetWidth, which are 0 in jsdom. Force a viewport so rows render.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 300,
  });
});

function fakeTransport() {
  return {
    send: async (command: string) => {
      if (command === "get_assets") return { ok: true, value: await getAssetsCall() };
      if (command === "get_asset_audit") {
        return { ok: true, value: await getAuditCall() };
      }
      throw new Error(`unexpected direct command in test: ${command}`);
    },
    sendBinary: async () => ({ ok: true, value: new Uint8Array() }),
    sendBytes: async () => ({ ok: true, value: undefined }),
    attachPort: () => {},
    shutdown: () => {},
    advanceGeneration: () => 0,
    adoptGeneration: () => {},
    snapshotGeneration: () => 0,
    pendingCount: 0,
    droppedFrames: 0,
  } as unknown as import("@workspace/platform").DirectTransport;
}

function fakeAppWithTransport() {
  return {
    directTransport: fakeTransport(),
    events: { on: () => () => {} },
  };
}

describe("AssetsBrowser search field", () => {
  beforeEach(() => {
    const assets = [
      sampleAsset("_attachments/cat.png"),
      sampleAsset("_attachments/dog.png"),
    ];
    fetchAssetsMock.mockReset().mockResolvedValue(assets);
    fetchAssetAuditMock.mockReset().mockResolvedValue({
      orphan_count: 0,
      duplicate_count: 0,
      assets,
    });
    getAssetsCall.mockReset().mockImplementation(() => fetchAssetsMock());
    getAuditCall.mockReset().mockImplementation(() => fetchAssetAuditMock());
  });

  it("names the filter field and narrows rows as the user types", async () => {
    render(<AssetsBrowser onOpen={vi.fn()} app={fakeAppWithTransport() as never} />);

    expect(await screen.findByText("cat.png")).toBeTruthy();
    expect(screen.getByText("dog.png")).toBeTruthy();

    const filter = screen.getByLabelText("Filter assets");
    fireEvent.change(filter, { target: { value: "cat" } });

    await waitFor(() => expect(screen.queryByText("dog.png")).toBeNull());
    expect(screen.getByText("cat.png")).toBeTruthy();
  });

  it("does not let a stale pull clobber a newer epoch", async () => {
    const handlers = new Map<string, Set<(payload: never) => void>>();
    const events = {
      on: (topic: string, listener: (payload: never) => void) => {
        let set = handlers.get(topic);
        if (!set) {
          set = new Set();
          handlers.set(topic, set);
        }
        set.add(listener);
        return () => {
          set.delete(listener);
        };
      },
      emit: (topic: string, payload: unknown) => {
        for (const handler of handlers.get(topic) ?? []) {
          handler(payload as never);
        }
      },
    };
    const stalePull = Promise.withResolvers<AssetInfo[]>();
    getAssetsCall
      .mockReset()
      .mockImplementationOnce(() => stalePull.promise)
      .mockResolvedValue([sampleAsset("_attachments/fresh.png")]);
    fetchAssetAuditMock.mockResolvedValue({
      orphan_count: 0,
      duplicate_count: 0,
      assets: [],
    });
    getAuditCall.mockReset().mockImplementation(() => fetchAssetAuditMock());
    const fakeApp = {
      events,
      directTransport: fakeTransport(),
    };

    render(<AssetsBrowser onOpen={vi.fn()} app={fakeApp as never} />);
    expect(getAssetsCall).toHaveBeenCalledTimes(1);

    act(() => {
      events.emit("vault:reset", {
        ingressEpoch: 1,
        generation: null,
        reason: "test",
      });
    });
    expect(await screen.findByText("fresh.png")).toBeTruthy();

    await act(async () => {
      stalePull.resolve([sampleAsset("_attachments/stale.png")]);
      await stalePull.promise;
    });
    expect(screen.getByText("fresh.png")).toBeTruthy();
    expect(screen.queryByText("stale.png")).toBeNull();
  });

  it("renders no clear affordance on the asset filter", async () => {
    render(<AssetsBrowser onOpen={vi.fn()} app={fakeAppWithTransport() as never} />);

    expect(await screen.findByText("cat.png")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Filter assets"), {
      target: { value: "cat" },
    });

    expect(screen.queryByRole("button", { name: /clear/i })).toBeNull();
  });
});
