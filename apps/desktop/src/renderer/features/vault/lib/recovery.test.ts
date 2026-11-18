import { describe, expect, it } from "vitest";
import { errorMessage, olderVersion } from "./recovery";

const versions = [
  { timestamp: "300" },
  { timestamp: "200" },
  { timestamp: "100" },
];

describe("errorMessage", () => {
  it("shows the host message without the RPC wrapper", () => {
    expect(
      errorMessage(
        new Error(
          "Error invoking remote method 'basalt:rpc': Error: Error: no workspace database installed",
        ),
      ),
    ).toBe("no workspace database installed");
  });

  it("keeps a message that carries no wrapper", () => {
    expect(errorMessage(new Error("version not found"))).toBe(
      "version not found",
    );
    expect(errorMessage("boom")).toBe("boom");
  });
});

describe("olderVersion", () => {
  it("returns the next entry in a newest-first timeline", () => {
    expect(olderVersion(versions as never, "300")).toEqual({ timestamp: "200" });
    expect(olderVersion(versions as never, "100")).toBeNull();
    expect(olderVersion(versions as never, null)).toBeNull();
  });
});
