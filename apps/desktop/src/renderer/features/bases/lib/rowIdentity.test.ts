import { describe, expect, it } from "vitest";
import { pathFromRowId, pathForRowKey, rowKey } from "./rowIdentity";

describe("pathFromRowId", () => {
  it("strips a trailing task line suffix", () => {
    expect(pathFromRowId("notes/a.md#12")).toBe("notes/a.md");
    expect(pathFromRowId("notes/a.md#007")).toBe("notes/a.md");
    expect(pathFromRowId("notes/a.md#4294967295")).toBe("notes/a.md");
  });

  it("leaves bare paths and non-line suffixes untouched", () => {
    expect(pathFromRowId("notes/a.md")).toBe("notes/a.md");
    expect(pathFromRowId("notes/a#b.md")).toBe("notes/a#b.md");
    expect(pathFromRowId("notes/a.md#0")).toBe("notes/a.md#0");
    expect(pathFromRowId("notes/a.md#12x")).toBe("notes/a.md#12x");
    expect(pathFromRowId("#12")).toBe("#12");
  });

  it("keeps digit suffixes above u32::MAX in the path (Rust parity)", () => {
    expect(pathFromRowId("notes/a.md#4294967296")).toBe("notes/a.md#4294967296");
    expect(pathFromRowId("notes/a.md#99999999999999999999")).toBe(
      "notes/a.md#99999999999999999999",
    );
  });
});

describe("rowKey / pathForRowKey", () => {
  it("prefers the producer row_id and falls back to the embedded path", () => {
    const taskRow = { path: "notes/a.md", row_id: "notes/a.md#3" };
    expect(rowKey(taskRow)).toBe("notes/a.md#3");
    expect(rowKey({ path: "notes/a.md" })).toBe("notes/a.md");
    expect(pathForRowKey([taskRow], "notes/a.md#3")).toBe("notes/a.md");
    expect(pathForRowKey([], "notes/a.md#3")).toBe("notes/a.md");
    expect(pathForRowKey([], "notes/a.md")).toBe("notes/a.md");
  });
});
