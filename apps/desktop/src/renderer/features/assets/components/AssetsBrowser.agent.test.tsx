/**
 * Agent snapshot seam for AssetsBrowser cleanup (spec §5.5): with issues
 * present, Clean up is gated with the exact orphan/duplicate sentence and
 * press is refused without approval and runs with it; with zero issues
 * the Reorganize branch is ungated. The filter field is findable by its
 * label in both branches.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { basename } from "@workspace/utils";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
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

const { fetchAssetsMock, fetchAssetAuditMock, cleanupAssetsMock, reorganizeAssetsMock } =
  vi.hoisted(() => ({
    fetchAssetsMock: vi.fn(),
    fetchAssetAuditMock: vi.fn(),
    cleanupAssetsMock: vi.fn(async () => undefined),
    reorganizeAssetsMock: vi.fn(async () => undefined),
  }));

vi.mock("../lib/assetIPC", () => ({
  fetchAssets: fetchAssetsMock,
  fetchAssetAudit: fetchAssetAuditMock,
  toAssetInfo: (row: unknown) => row,
  cleanupAssets: cleanupAssetsMock,
  reorganizeAssets: reorganizeAssetsMock,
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
        if (command === "get_assets") return wrap(fetchAssetsMock)();
        if (command === "get_asset_audit") return wrap(fetchAssetAuditMock)();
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
      get_assets: wrap(fetchAssetsMock),
      get_asset_audit: wrap(fetchAssetAuditMock),
      },
    }),
  };
});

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

let approved = true;
const agent = createAgent({
  allow: (step) => (step.confirm ? approved : true),
});

function liveButton(label: string) {
  return agent
    .snapshot()
    .find((item) => item.label === label && !item.offPage);
}

function seedAudit(orphanCount: number, duplicateCount: number) {
  const assets = [sampleAsset("_attachments/cat.png")];
  fetchAssetsMock.mockReset().mockResolvedValue(assets);
  fetchAssetAuditMock.mockReset().mockResolvedValue({
    orphan_count: orphanCount,
    duplicate_count: duplicateCount,
    assets,
  });
}

beforeEach(() => {
  cleanupAssetsMock.mockClear();
  reorganizeAssetsMock.mockClear();
});

afterEach(() => {
  cleanup();
  approved = true;
});

function fakeTransport() {
  return {
    send: async (command: string) => {
      if (command === "get_assets") return { ok: true, value: await fetchAssetsMock() };
      if (command === "get_asset_audit") {
        return { ok: true, value: await fetchAssetAuditMock() };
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

const fakeApp = {
  directTransport: fakeTransport(),
  events: { on: () => () => {} },
};

describe("AssetsBrowser agent snapshot", () => {
  it("gates Clean up with the exact orphan/duplicate sentence, refusing then approving", async () => {
    seedAudit(2, 1);
    render(<AssetsBrowser onOpen={vi.fn()} app={fakeApp as never} />);

    expect(await screen.findByRole("button", { name: "Clean up" })).toBeTruthy();
    expect(await screen.findByText("cat.png")).toBeTruthy();

    const filter = agent
      .snapshot()
      .find((item) => item.label === "Filter assets" && !item.offPage);
    expect(filter).toBeTruthy();

    const cleanup = liveButton("Clean up");
    expect(cleanup).toBeTruthy();
    expect(cleanup!.confirm).toBe(
      "Deletes 2 orphaned asset(s) and consolidates 1 duplicate(s)",
    );
    expect(
      screen.getByRole("button", { name: "Clean up" }).getAttribute("data-agent-confirm"),
    ).toBe("Deletes 2 orphaned asset(s) and consolidates 1 duplicate(s)");

    approved = false;
    const refused = await agent.act({
      steps: [{ ref: cleanup!.ref, action: "press" }],
    });
    expect(refused.ok).toBe(false);
    expect(refused.error?.message).toContain(
      "Deletes 2 orphaned asset(s) and consolidates 1 duplicate(s)",
    );
    expect(cleanupAssetsMock).not.toHaveBeenCalled();

    approved = true;
    const confirmed = await agent.act({
      steps: [{ ref: cleanup!.ref, action: "press" }],
    });
    expect(confirmed.ok).toBe(true);
    await waitFor(() => expect(cleanupAssetsMock).toHaveBeenCalledTimes(1));
    expect(reorganizeAssetsMock).not.toHaveBeenCalled();
  });

  it("leaves the zero-issues Reorganize branch ungated", async () => {
    seedAudit(0, 0);
    render(<AssetsBrowser onOpen={vi.fn()} app={fakeApp as never} />);

    expect(await screen.findByRole("button", { name: "Reorganize" })).toBeTruthy();

    const reorganize = liveButton("Reorganize");
    expect(reorganize).toBeTruthy();
    expect(reorganize!.confirm).toBeUndefined();
    expect(
      screen.getByRole("button", { name: "Reorganize" }).hasAttribute("data-agent-confirm"),
    ).toBe(false);
    expect(liveButton("Clean up")).toBeUndefined();

    const filter = agent
      .snapshot()
      .find((item) => item.label === "Filter assets" && !item.offPage);
    expect(filter).toBeTruthy();

    approved = false;
    const pressed = await agent.act({
      steps: [{ ref: reorganize!.ref, action: "press" }],
    });
    expect(pressed.ok).toBe(true);
    await waitFor(() => expect(reorganizeAssetsMock).toHaveBeenCalledTimes(1));
    expect(cleanupAssetsMock).not.toHaveBeenCalled();
  });
});
