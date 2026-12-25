// Verifies the real committed frontmatter WASM artifact loads through an
// `EditorWasmRuntimeLike` host runtime without latching failures.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorWasmRuntimeLike } from "./frontmatter-wasm";

const mockInit = vi.hoisted(() => vi.fn());

vi.mock("../components/frontmatter.wasm?init", () => ({ default: mockInit }));

const ARTIFACT = fileURLToPath(
  new URL("../components/frontmatter.wasm", import.meta.url),
);
const FIXTURE = "---\ntitle: Retry\n---\nBody text.";

async function freshInstance(): Promise<WebAssembly.Instance> {
  const { instance } = await WebAssembly.instantiate(
    readFileSync(ARTIFACT),
    {},
  );
  return instance;
}

function makeRuntime(loader: () => Promise<unknown>): EditorWasmRuntimeLike & {
  status: "idle" | "ready" | "error";
} {
  let loaded: unknown = null;
  let inflight: Promise<unknown> | null = null;
  const runtime: EditorWasmRuntimeLike & { status: "idle" | "ready" | "error" } = {
    status: "idle",
    get exports() {
      return loaded;
    },
    async ensureLoaded() {
      if (loaded !== null) return loaded;
      if (inflight) return inflight;
      inflight = loader()
        .then((ex) => {
          loaded = ex;
          inflight = null;
          runtime.status = "ready";
          return ex;
        })
        .catch((err: unknown) => {
          loaded = null;
          inflight = null;
          runtime.status = "error";
          throw err;
        });
      return inflight;
    },
    reset() {
      loaded = null;
      inflight = null;
      runtime.status = "idle";
    },
    registerLinkRulesInstaller() {
      return { dispose: () => {} };
    },
  };
  return runtime;
}

describe("initFrontmatterWasm (host WasmRuntimeService contract)", () => {
  beforeEach(() => {
    vi.resetModules();
    mockInit.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("retries init after a failed attempt instead of latching", async () => {
    const {
      bindEditorWasmRuntime,
      initFrontmatterWasm,
      loadEditorWasmExports,
      parseFrontmatterSync,
    } = await import("./frontmatter-wasm");
    const runtime = makeRuntime(loadEditorWasmExports);
    bindEditorWasmRuntime(runtime);

    mockInit.mockRejectedValueOnce(new Error("load failed"));
    await initFrontmatterWasm();
    expect(runtime.status).toBe("error");
    expect(parseFrontmatterSync(FIXTURE)).toBeNull();

    mockInit.mockResolvedValueOnce(await freshInstance());
    await initFrontmatterWasm();
    expect(runtime.status).toBe("ready");
    expect(mockInit).toHaveBeenCalledTimes(2);

    const model = parseFrontmatterSync(FIXTURE);
    expect(model?.entries).toEqual([
      {
        key: "title",
        value: { type: "text", value: "Retry" },
        keySpan: { start: 4, end: 9 },
        valueSpan: { start: 11, end: 16 },
      },
    ]);
    bindEditorWasmRuntime(null);
  });

  it("caches a successful init across calls", async () => {
    const {
      bindEditorWasmRuntime,
      initFrontmatterWasm,
      loadEditorWasmExports,
    } = await import("./frontmatter-wasm");
    const runtime = makeRuntime(loadEditorWasmExports);
    bindEditorWasmRuntime(runtime);

    mockInit.mockResolvedValue(await freshInstance());
    await initFrontmatterWasm();
    await initFrontmatterWasm();
    expect(mockInit).toHaveBeenCalledTimes(1);
    bindEditorWasmRuntime(null);
  });
});
