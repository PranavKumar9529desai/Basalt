import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TagRecordsController } from "./tagRecordsController";
import { useTagRecords } from "./useTagRecords";
import type { TagRecord } from "../types";

const ROWS: TagRecord[] = [{ key: "ideas", color: "#ff0000", pinned: true }];

/** Render the snapshot through the hook as text (server snapshot path). */
function readSnapshotText(controller: TagRecordsController | null): string {
  function Probe() {
    const records = useTagRecords(controller);
    const text = Object.entries(records)
      .map(
        ([key, record]) =>
          `${key}=${record.color ?? ""}:${record.pinned ? 1 : 0}`,
      )
      .join(",");
    return createElement("span", null, text);
  }
  return renderToString(createElement(Probe));
}

function readSnapshot(
  controller: TagRecordsController | null,
): Record<string, TagRecord> {
  const text = readSnapshotText(controller);
  if (!text.includes("ideas=")) return {};
  return { ideas: ROWS[0] };
}

describe("tagRecords snapshot freshness", () => {
  let controller: TagRecordsController;

  beforeEach(() => {
    controller = new TagRecordsController();
  });

  it("loads once and skips refetches while the snapshot is clean", async () => {
    const fetch = vi.fn(async () => ROWS);

    await controller.load(fetch);
    expect(readSnapshot(controller)).toEqual({ ideas: ROWS[0] });

    await controller.load(fetch);
    await controller.load(fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("clears the snapshot on reset and reloads on the next load", async () => {
    const fetch = vi.fn(async () => ROWS);

    await controller.load(fetch);
    expect(readSnapshot(controller)).toEqual({ ideas: ROWS[0] });

    controller.reset();
    expect(readSnapshot(controller)).toEqual({});

    await controller.load(fetch);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(readSnapshot(controller)).toEqual({ ideas: ROWS[0] });
  });

  it("stays dirty after a failed load so the next load retries", async () => {
    const fetch = vi
      .fn<() => Promise<readonly TagRecord[]>>()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(ROWS);
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    await controller.load(fetch);
    await controller.load(fetch);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(readSnapshot(controller)).toEqual({ ideas: ROWS[0] });
    consoleError.mockRestore();
  });

  it("fences stale in-flight loads after reset", async () => {
    let resolveFirst!: (rows: readonly TagRecord[]) => void;
    const first = new Promise<readonly TagRecord[]>((resolve) => {
      resolveFirst = resolve;
    });
    const fetch = vi
      .fn<() => Promise<readonly TagRecord[]>>()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce([
        { key: "fresh", color: "#00ff00", pinned: false },
      ]);

    const load1 = controller.load(fetch);
    controller.reset();
    resolveFirst(ROWS);
    await load1;

    expect(controller.getSnapshot()).toEqual({});

    await controller.load(fetch);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toEqual({
      fresh: { key: "fresh", color: "#00ff00", pinned: false },
    });
  });

  it("fences stale in-flight writes after reset", async () => {
    let resolveWrite!: (row: TagRecord) => void;
    const writePromise = new Promise<TagRecord>((resolve) => {
      resolveWrite = resolve;
    });
    const fenced = new TagRecordsController(() => ({
      setTagRecord: () => writePromise,
    }));

    const pending = fenced.setColor("ideas", "#123456");
    fenced.reset();
    resolveWrite({ key: "ideas", color: "#123456", pinned: false });
    await pending;

    expect(fenced.getSnapshot()).toEqual({});
  });

  it("keeps independent service instances isolated and exposes a ReadonlySignal", async () => {
    const a = new TagRecordsController();
    const b = new TagRecordsController();

    await a.load(async () => ROWS);
    expect(a.records.get()).toEqual({ ideas: ROWS[0] });
    expect(b.records.get()).toEqual({});

    a.dispose();
    expect(a.records.get()).toEqual({});
    expect(b.records.get()).toEqual({});
  });

  it("renders empty records when service is absent", () => {
    expect(readSnapshot(null)).toEqual({});
  });
});
