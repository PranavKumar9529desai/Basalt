import { beforeEach, describe, expect, it, vi } from "vitest";

import { getPlatform, suggestFiles } from "@workspace/platform";

describe("suggestFiles transport seam", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("forwards mode and limit to the suggest endpoint", async () => {
    const invoke = vi
      .spyOn(getPlatform(), "invoke")
      .mockResolvedValue([]);
    await suggestFiles({ query: "beta", mode: "link", limit: 20 });
    expect(invoke).toHaveBeenCalledWith("suggest", {
      query: "beta",
      mode: "link",
      limit: 20,
    });
  });

  it("preserves the open mode used by file pickers", async () => {
    const invoke = vi
      .spyOn(getPlatform(), "invoke")
      .mockResolvedValue([]);
    await suggestFiles({ query: "", mode: "open", limit: 20 });
    expect(invoke).toHaveBeenCalledWith("suggest", {
      query: "",
      mode: "open",
      limit: 20,
    });
  });
});
