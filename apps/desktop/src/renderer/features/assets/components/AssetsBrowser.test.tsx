import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { basename } from "@workspace/utils";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { useAssetsStore } from "../store";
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

const { fetchAssetsMock, fetchAssetAuditMock } = vi.hoisted(() => ({
  fetchAssetsMock: vi.fn(),
  fetchAssetAuditMock: vi.fn(),
}));

vi.mock("../lib/assetIPC", () => ({
  fetchAssets: fetchAssetsMock,
  fetchAssetAudit: fetchAssetAuditMock,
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
    useAssetsStore.setState({
      assets: [],
      filter: "all",
      search: "",
      showDuplicatesOnly: false,
      showOrphansOnly: false,
      auditReport: null,
      loading: false,
    });
  });

  it("names the filter field and narrows rows as the user types", async () => {
    render(<AssetsBrowser onOpen={vi.fn()} />);

    expect(await screen.findByText("cat.png")).toBeTruthy();
    expect(screen.getByText("dog.png")).toBeTruthy();

    const filter = screen.getByLabelText("Filter assets");
    fireEvent.change(filter, { target: { value: "cat" } });

    await waitFor(() =>
      expect(screen.queryByText("dog.png")).toBeNull(),
    );
    expect(screen.getByText("cat.png")).toBeTruthy();
    expect(useAssetsStore.getState().search).toBe("cat");
  });

  it("renders no clear affordance on the asset filter", async () => {
    render(<AssetsBrowser onOpen={vi.fn()} />);

    expect(await screen.findByText("cat.png")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Filter assets"), {
      target: { value: "cat" },
    });

    expect(screen.queryByRole("button", { name: /clear/i })).toBeNull();
  });
});
