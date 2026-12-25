// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { AssetInfo } from "../types";
import { AssetsRuntimeController } from "./assetsRuntime";

function asset(path: string): AssetInfo {
  return {
    path,
    file_name: path.split("/").pop() ?? path,
    file_type: "image",
    mime_type: "image/png",
    size_bytes: 10,
    content_hash: path,
    width: null,
    height: null,
    embeds_by: [],
    linked_by: [],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("AssetsRuntimeController fetch fencing", () => {
  it("ignores an older pull that resolves after a newer pull", async () => {
    const first = deferred<AssetInfo[]>();
    const second = deferred<AssetInfo[]>();
    const pulls = [first.promise, second.promise];
    let call = 0;
    const runtime = new AssetsRuntimeController({
      fetchAssetsPort: {
        fetchAssets: () => pulls[call++]!,
      },
    });
    const pendingFirst = runtime.fetchAssets();
    const pendingSecond = runtime.fetchAssets();
    const fresh = [asset("_attachments/new.png"), asset("_attachments/new2.png")];
    second.resolve(fresh);
    await expect(pendingSecond).resolves.toEqual(fresh);
    first.resolve([asset("_attachments/old.png")]);
    await expect(pendingFirst).resolves.toBeUndefined();
    expect(runtime.getAssets()).toEqual(fresh);
    expect(runtime.isLoading()).toBe(false);
  });

  it("drops in-flight pulls and stale failures after reset or dispose", async () => {
    const pending = deferred<AssetInfo[]>();
    const failing = deferred<AssetInfo[]>();
    const queue = [pending.promise, failing.promise];
    const runtime = new AssetsRuntimeController({
      fetchAssetsPort: {
        fetchAssets: () => queue.shift()!,
      },
    });
    const stale = runtime.fetchAssets();
    runtime.reset();
    expect(runtime.isLoading()).toBe(false);
    pending.resolve([asset("_attachments/stale.png")]);
    await expect(stale).resolves.toBeUndefined();
    expect(runtime.getAssets()).toEqual([]);

    const staleFailure = runtime.fetchAssets();
    runtime.dispose();
    failing.reject(new Error("late failure"));
    await expect(staleFailure).resolves.toBeUndefined();
    expect(runtime.getAssets()).toEqual([]);
    await expect(runtime.fetchAssets()).resolves.toBeUndefined();
  });
});
