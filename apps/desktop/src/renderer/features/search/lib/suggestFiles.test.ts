import { describe, expect, it, vi } from "vitest";

describe("suggestFiles transport seam", () => {
  async function withBridge() {
    vi.resetModules();
    const invoke = vi.fn(async (..._args: unknown[]) => [] as unknown[]);
    vi.stubGlobal("window", {
      basalt: { invoke, listen: () => () => {} },
      addEventListener: () => {},
      postMessage: () => {},
    });
    const { createBrowserTransport, createEndpointTables, suggestFiles } =
      await import("@workspace/platform");
    const transport = createBrowserTransport();
    const send = vi.spyOn(transport, "send").mockImplementation(async (cmd, args) => {
      await invoke(cmd, args);
      return { ok: true, value: [] };
    });
    void send;
    const endpoints = createEndpointTables(transport);
    return { suggestFiles, endpoints, invoke };
  }

  it("forwards mode and limit to the suggest endpoint", async () => {
    const { suggestFiles, endpoints, invoke } = await withBridge();
    await suggestFiles(endpoints, { query: "beta", mode: "link", limit: 20 });
    expect(invoke).toHaveBeenCalledWith("suggest", {
      query: "beta",
      mode: "link",
      limit: 20,
    });
    vi.unstubAllGlobals();
  });

  it("preserves the open mode used by file pickers", async () => {
    const { suggestFiles, endpoints, invoke } = await withBridge();
    await suggestFiles(endpoints, { query: "", mode: "open", limit: 20 });
    expect(invoke).toHaveBeenCalledWith("suggest", {
      query: "",
      mode: "open",
      limit: 20,
    });
    vi.unstubAllGlobals();
  });
});
