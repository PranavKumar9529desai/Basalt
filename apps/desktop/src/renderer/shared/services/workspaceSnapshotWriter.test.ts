import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceSnapshot } from "../../features/vault/types";
import {
  createWorkspaceSnapshotWriter,
  type WorkspaceSnapshotReader,
  type WorkspaceSnapshotWriterSink,
} from "./workspaceSnapshotWriter";

function fakeReader() {
  let snapshot: WorkspaceSnapshot = { version: 1, treeExpandedFolders: [] };
  let revision = 1;
  return {
    set(folders: string[]): void {
      revision += 1;
      snapshot = { version: 1, treeExpandedFolders: folders };
    },
    reader: {
      read: () => ({ snapshot, revision }),
    } satisfies WorkspaceSnapshotReader,
  };
}

describe("workspace snapshot writer", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("persists only the final bytes after several queued edits", async () => {
    vi.useFakeTimers();
    const source = fakeReader();
    const sink: WorkspaceSnapshotWriterSink = {
      write: vi.fn().mockResolvedValue(undefined),
    };
    const writer = createWorkspaceSnapshotWriter({
      reader: source.reader,
      sink,
    });

    source.set(["a"]);
    writer.schedule();
    source.set(["a", "b"]);
    writer.schedule();
    source.set(["a", "b", "c"]);
    writer.schedule();
    await vi.advanceTimersByTimeAsync(1000);

    expect(sink.write).toHaveBeenCalledTimes(1);
    expect(sink.write).toHaveBeenCalledWith(
      { version: 1, treeExpandedFolders: ["a", "b", "c"] },
      { immediate: false },
    );

    const verdict = await writer.flush();
    expect(verdict).toEqual({ status: "durable", revision: 4 });
    expect(sink.write).toHaveBeenCalledTimes(1);
    writer.dispose();
  });

  it("resolves only when the newest revision survives a superseded write", async () => {
    const source = fakeReader();
    const pending: Array<() => void> = [];
    const sink: WorkspaceSnapshotWriterSink = {
      write: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            pending.push(resolve);
          }),
      ),
    };
    const writer = createWorkspaceSnapshotWriter({
      reader: source.reader,
      sink,
    });

    source.set(["first"]);
    const verdict = writer.flush();
    expect(sink.write).toHaveBeenCalledTimes(1);

    source.set(["newest"]);
    pending[0]();
    await Promise.resolve();

    expect(sink.write).toHaveBeenCalledTimes(2);
    expect(sink.write).toHaveBeenLastCalledWith(
      { version: 1, treeExpandedFolders: ["newest"] },
      { immediate: false },
    );

    let settled = false;
    void verdict.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    pending[1]();
    await expect(verdict).resolves.toEqual({
      status: "durable",
      revision: 3,
    });
    writer.dispose();
  });

  it("reports a failed durability verdict instead of swallowing the write error", async () => {
    const source = fakeReader();
    const reason = new Error("disk full");
    const sink: WorkspaceSnapshotWriterSink = {
      write: vi.fn().mockRejectedValueOnce(reason).mockResolvedValue(undefined),
    };
    const writer = createWorkspaceSnapshotWriter({
      reader: source.reader,
      sink,
    });

    source.set(["at-risk"]);
    const failed = await writer.flush({ immediate: true });
    expect(failed).toEqual({ status: "failed", revision: 2, reason });
    expect(sink.write).toHaveBeenCalledWith(
      { version: 1, treeExpandedFolders: ["at-risk"] },
      { immediate: true },
    );

    const durable = await writer.flush();
    expect(durable).toEqual({ status: "durable", revision: 2 });
    expect(sink.write).toHaveBeenCalledTimes(2);
    writer.dispose();
  });

  it("writes no state back while hydrating", async () => {
    vi.useFakeTimers();
    const source = fakeReader();
    const sink: WorkspaceSnapshotWriterSink = {
      write: vi.fn().mockResolvedValue(undefined),
    };
    const writer = createWorkspaceSnapshotWriter({
      reader: source.reader,
      sink,
    });

    const result = writer.runWhileHydrating(() => {
      source.set(["hydrated"]);
      writer.schedule();
      return 7;
    });
    expect(result).toBe(7);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sink.write).not.toHaveBeenCalled();

    await expect(writer.flush()).resolves.toEqual({
      status: "durable",
      revision: 2,
    });
    expect(sink.write).toHaveBeenCalledTimes(1);
    writer.dispose();
  });

  it("returns a failed verdict when preparation rejects", async () => {
    const reason = new Error("memento failed");
    const sink: WorkspaceSnapshotWriterSink = {
      write: vi.fn().mockResolvedValue(undefined),
    };
    const writer = createWorkspaceSnapshotWriter({
      reader: fakeReader().reader,
      sink,
      prepare: () => Promise.reject(reason),
    });

    await expect(writer.flush()).resolves.toEqual({
      status: "failed",
      revision: -1,
      reason,
    });
    expect(sink.write).not.toHaveBeenCalled();
    writer.dispose();
  });
});
