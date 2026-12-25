import { describe, expect, it, vi } from "vitest";
import { createWasmRuntimeService } from "./wasmService";

describe("WasmRuntimeService", () => {
  it("stays idle until ensureLoaded and shares one single-flight load", async () => {
    const exportsObj = { id: "wasm-1" };
    let resolveLoad: ((v: typeof exportsObj) => void) | undefined;
    const loader = vi.fn(
      () =>
        new Promise<typeof exportsObj>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const wasm = createWasmRuntimeService({ loader });

    expect(wasm.status).toBe("idle");
    expect(wasm.isReady).toBe(false);
    expect(wasm.exports).toBeNull();
    expect(loader).not.toHaveBeenCalled();

    const p1 = wasm.ensureLoaded();
    const p2 = wasm.ensureLoaded();
    expect(wasm.status).toBe("loading");
    expect(loader).toHaveBeenCalledTimes(1);

    resolveLoad?.(exportsObj);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(exportsObj);
    expect(r2).toBe(exportsObj);
    expect(wasm.status).toBe("ready");
    expect(wasm.isReady).toBe(true);
    expect(wasm.error).toBeNull();
  });

  it("does not latch failures so retry recovers and re-runs link-rule installers", async () => {
    const freshExports = { version: 2 };
    let attempt = 0;
    const loader = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) throw new Error("compile failed");
      return freshExports;
    });
    const wasm = createWasmRuntimeService({ loader });
    const installed: unknown[] = [];
    const seenStates: string[] = [];
    wasm.state.subscribe(() => seenStates.push(wasm.status));
    wasm.registerLinkRulesInstaller((ex) => installed.push(ex));

    await expect(wasm.ensureLoaded()).rejects.toThrow("compile failed");
    expect(wasm.status).toBe("error");
    expect(wasm.error).toBe("compile failed");
    expect(wasm.exports).toBeNull();
    expect(installed).toEqual([]);

    await expect(wasm.retry()).resolves.toBe(freshExports);
    expect(wasm.status).toBe("ready");
    expect(wasm.error).toBeNull();
    expect(installed).toEqual([freshExports]);
    expect(loader).toHaveBeenCalledTimes(2);
    expect(seenStates).toContain("error");
    expect(seenStates.at(-1)).toBe("ready");
  });

  it("runs late installers immediately when ready, isolates throwing installers, and cleans up on dispose", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const exportsObj = { ok: true };
      const wasm = createWasmRuntimeService({
        loader: async () => exportsObj,
      });
      wasm.registerLinkRulesInstaller(() => {
        throw new Error("broken rules adapter");
      });

      await expect(wasm.ensureLoaded()).resolves.toBe(exportsObj);
      expect(wasm.status).toBe("ready");

      const late = vi.fn();
      const sub = wasm.registerLinkRulesInstaller(late);
      expect(late).toHaveBeenCalledWith(exportsObj);

      sub.dispose();
      wasm.reset();
      expect(wasm.status).toBe("idle");
      await wasm.ensureLoaded();
      expect(late).toHaveBeenCalledTimes(1);

      wasm.dispose();
      await expect(wasm.ensureLoaded()).rejects.toThrow(/disposed/i);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
