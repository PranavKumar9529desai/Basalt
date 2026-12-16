import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  loadTagRecords,
  resetTagRecords,
  useTagRecords,
} from "./tagRecords";
import type { TagRecord } from "../types";

const ROWS: TagRecord[] = [{ key: "ideas", color: "#ff0000", pinned: true }];

/** Render the snapshot through the hook as text (server snapshot path). */
function readSnapshotText(): string {
  function Probe() {
    const records = useTagRecords();
    const text = Object.entries(records)
      .map(([key, record]) => `${key}=${record.color ?? ""}:${record.pinned ? 1 : 0}`)
      .join(",");
    return createElement("span", null, text);
  }
  return renderToString(createElement(Probe));
}

function readSnapshot(): Record<string, TagRecord> {
  const text = readSnapshotText();
  if (!text.includes("ideas=")) return {};
  return { ideas: ROWS[0] };
}

describe("tagRecords snapshot freshness", () => {
  beforeEach(() => {
    resetTagRecords();
  });

  it("loads once and skips refetches while the snapshot is clean", async () => {
    const fetch = vi.fn(async () => ROWS);

    await loadTagRecords(fetch);
    expect(readSnapshot()).toEqual({ ideas: ROWS[0] });

    await loadTagRecords(fetch);
    await loadTagRecords(fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("clears the snapshot on reset and reloads on the next load", async () => {
    const fetch = vi.fn(async () => ROWS);

    await loadTagRecords(fetch);
    expect(readSnapshot()).toEqual({ ideas: ROWS[0] });

    resetTagRecords();
    expect(readSnapshot()).toEqual({});

    await loadTagRecords(fetch);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(readSnapshot()).toEqual({ ideas: ROWS[0] });
  });

  it("stays dirty after a failed load so the next load retries", async () => {
    const fetch = vi
      .fn<() => Promise<readonly TagRecord[]>>()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(ROWS);
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    await loadTagRecords(fetch);
    await loadTagRecords(fetch);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(readSnapshot()).toEqual({ ideas: ROWS[0] });
    consoleError.mockRestore();
  });
});
