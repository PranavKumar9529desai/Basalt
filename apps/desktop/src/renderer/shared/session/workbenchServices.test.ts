import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

import { useVaultTreeStore, type FlatTreeNode } from "../../features/vault";
import { useSessionStore } from "./sessionStore";
import { clearAssetUrlCache, workbenchServices } from "./workbenchServices";

const { mockQueries } = vi.hoisted(() => ({
  mockQueries: () => {
    const hostCall = vi.fn<
      (endpoint: string, args?: unknown) => Promise<unknown>
    >(async () => []);
    return new Proxy(
      {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
      {
        get(_target, endpoint: string) {
          return (...args: unknown[]) =>
            hostCall(endpoint, ...args).then((value) => ({ ok: true, value }));
        },
      },
    );
  },
}));

const key = (entry: string, rank: number) => ({ key: entry, rank });

describe("workbenchServices - resolveAsset", () => {
  const treeNodes: FlatTreeNode[] = [
    {
      path: "_attachments/photo.png",
      name: "photo.png",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [
        key("_attachments/photo.png", 0),
        key("photo.png", 2),
        key("photo", 3),
      ],
    },
    {
      path: "_attachments/IBM MainFrame/IMG.png",
      name: "IMG.png",
      kind: "file",
      depth: 2,
      childCount: 0,
      linkKeys: [key("_attachments/IBM MainFrame/IMG.png", 0)],
    },
    {
      path: "_attachments/widget.html",
      name: "widget.html",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [key("_attachments/widget.html", 0), key("widget", 3)],
    },
    {
      path: "_attachments/diagram.svg",
      name: "diagram.svg",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [key("_attachments/diagram.svg", 0), key("diagram", 3)],
    },
    {
      path: "folder/duplicate.png",
      name: "duplicate.png",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [key("folder/duplicate.png", 0), key("duplicate.png", 2)],
    },
    {
      path: "other/duplicate.png",
      name: "duplicate.png",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [key("other/duplicate.png", 0), key("duplicate.png", 2)],
    },
  ];

  beforeEach(() => {
    clearAssetUrlCache();
    useSessionStore.getState().setVaultPath("/home/user/vault");
    useVaultTreeStore.getState().setTreeNodes(treeNodes);
  });

  it("returns null when vaultPath is empty", () => {
    useSessionStore.getState().setVaultPath("");
    expect(workbenchServices.resolveAsset?.("_attachments/photo.png")).toBeNull();
  });

  it("resolves direct vault-relative paths to convertFileSrc asset URLs", () => {
    expect(workbenchServices.resolveAsset?.("_attachments/photo.png")).toBe(
      "asset://localhost//home/user/vault/_attachments/photo.png",
    );
  });

  it("encodes spaces in asset paths", () => {
    expect(
      workbenchServices.resolveAsset?.("_attachments/IBM MainFrame/IMG.png"),
    ).toBe(
      "asset://localhost//home/user/vault/_attachments/IBM%20MainFrame/IMG.png",
    );
  });

  it("resolves filename stem without extension to matching asset", () => {
    expect(workbenchServices.resolveAsset?.("diagram")).toBe(
      "asset://localhost//home/user/vault/_attachments/diagram.svg",
    );
  });

  it("normalizes Windows-style backslashes in vaultPath and targets", () => {
    useSessionStore.getState().setVaultPath("C:\\Users\\alice\\vault\\");
    expect(workbenchServices.resolveAsset?.("_attachments\\photo.png")).toBe(
      "asset://localhost/C:/Users/alice/vault/_attachments/photo.png",
    );
  });

  it("never mints an asset URL for an html widget", () => {
    expect(
      workbenchServices.resolveAsset?.("_attachments/widget.html"),
    ).toBeNull();
    expect(workbenchServices.resolveAsset?.("widget")).toBeNull();
  });

  it("resolves an ambiguous bare name deterministically", () => {
    expect(workbenchServices.resolveAsset?.("duplicate.png")).toBe(
      "asset://localhost//home/user/vault/folder/duplicate.png",
    );
  });

  it("rejects path traversal and absolute paths", () => {
    expect(workbenchServices.resolveAsset?.("../secret.png")).toBeNull();
    expect(workbenchServices.resolveAsset?.("/etc/shadow.png")).toBeNull();
  });
});
