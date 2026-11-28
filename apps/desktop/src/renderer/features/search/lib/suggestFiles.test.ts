import { describe, expect, it, vi } from "vitest";

describe("suggestFiles transport seam", () => {
  async function withBridge() {
    vi.resetModules();
    const invoke = vi.fn(async () => []);
    vi.stubGlobal("window", {
      basalt: { invoke, listen: () => () => {} },
    });
    const { suggestFiles } = await import("@workspace/platform");
    return { suggestFiles, invoke };
  }

  it("forwards mode and limit to the suggest endpoint", async () => {
    const { suggestFiles, invoke } = await withBridge();
    await suggestFiles({ query: "beta", mode: "link", limit: 20 });
    expect(invoke).toHaveBeenCalledWith("suggest", {
      query: "beta",
      mode: "link",
      limit: 20,
    });
    vi.unstubAllGlobals();
  });

  it("preserves the open mode used by file pickers", async () => {
    const { suggestFiles, invoke } = await withBridge();
    await suggestFiles({ query: "", mode: "open", limit: 20 });
    expect(invoke).toHaveBeenCalledWith("suggest", {
      query: "",
      mode: "open",
      limit: 20,
    });
    vi.unstubAllGlobals();
  });
});
