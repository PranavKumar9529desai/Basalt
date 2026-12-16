import { describe, expect, it } from "vitest";

import { hasErrorCode, isConflict, isSuperseded } from "./errorCode";

describe("hasErrorCode", () => {
  it("reads the code off every coded shape", () => {
    expect(hasErrorCode({ code: "conflict" }, "conflict")).toBe(true);
    expect(
      hasErrorCode({ failure: { code: "conflict", message: "x" } }, "conflict"),
    ).toBe(true);
    expect(
      hasErrorCode(
        { error: { code: "conflict", endpoint: "boot", message: "x" } },
        "conflict",
      ),
    ).toBe(true);
    const thrown = Object.assign(new Error("conflict (save_note): stale"), {
      code: "conflict",
      failure: { code: "conflict", endpoint: "save_note", message: "stale" },
    });
    expect(hasErrorCode(thrown, "conflict")).toBe(true);
  });

  it("never matches on message text", () => {
    expect(hasErrorCode(new Error("conflict: changed"), "conflict")).toBe(
      false,
    );
    expect(hasErrorCode({ failure: { message: "conflict" } }, "conflict")).toBe(
      false,
    );
    expect(hasErrorCode({ code: "io" }, "conflict")).toBe(false);
  });

  it("keeps superseded, aborted and stale_generation disjoint", () => {
    expect(isSuperseded({ code: "superseded" })).toBe(true);
    expect(isSuperseded({ error: { code: "superseded" } })).toBe(true);
    expect(isSuperseded({ code: "aborted" })).toBe(false);
    expect(isSuperseded({ code: "stale_generation" })).toBe(false);
    expect(hasErrorCode({ code: "aborted" }, "aborted")).toBe(true);
    expect(hasErrorCode({ code: "stale_generation" }, "stale_generation")).toBe(
      true,
    );
  });

  it("recognizes conflict through isConflict on all shapes", () => {
    expect(isConflict({ code: "conflict" })).toBe(true);
    expect(isConflict({ failure: { code: "conflict" } })).toBe(true);
    expect(isConflict({ error: { code: "conflict" } })).toBe(true);
    expect(isConflict({ code: "superseded" })).toBe(false);
  });

  it("rejects non-objects and array shapes", () => {
    expect(hasErrorCode(null, "conflict")).toBe(false);
    expect(hasErrorCode(undefined, "conflict")).toBe(false);
    expect(hasErrorCode("conflict", "conflict")).toBe(false);
    expect(hasErrorCode(42, "conflict")).toBe(false);
    expect(hasErrorCode([], "conflict")).toBe(false);
    expect(hasErrorCode({ failure: "conflict" }, "conflict")).toBe(false);
    expect(hasErrorCode({ error: null }, "conflict")).toBe(false);
  });
});
