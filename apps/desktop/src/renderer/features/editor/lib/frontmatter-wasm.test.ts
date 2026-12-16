// Seam: a failed first load is not cached forever. A rejected
// first attempt drops the cached promise, so the next call re-runs `init()`
// and the synchronous parser recovers on the fresh instance (the real
// committed artifact, driven through its real C-ABI).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

describe("initFrontmatterWasm", () => {
  beforeEach(() => {
    vi.resetModules();
    mockInit.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("retries init after a failed attempt instead of latching", async () => {
    const { initFrontmatterWasm, parseFrontmatterSync } =
      await import("./frontmatter-wasm");

    mockInit.mockRejectedValueOnce(new Error("load failed"));
    await initFrontmatterWasm();
    expect(parseFrontmatterSync(FIXTURE)).toBeNull();

    mockInit.mockResolvedValueOnce(await freshInstance());
    await initFrontmatterWasm();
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
  });

  it("caches a successful init across calls", async () => {
    const { initFrontmatterWasm } = await import("./frontmatter-wasm");

    mockInit.mockResolvedValue(await freshInstance());
    await initFrontmatterWasm();
    await initFrontmatterWasm();
    expect(mockInit).toHaveBeenCalledTimes(1);
  });
});
