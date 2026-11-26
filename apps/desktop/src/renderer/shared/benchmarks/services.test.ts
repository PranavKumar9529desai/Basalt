import { beforeEach, describe, expect, it, vi } from "vitest";

const files = new Map<string, string>();

vi.mock("@workspace/platform", () => ({
  invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
    if (cmd === "delete_paths") {
      for (const p of (args.paths as string[]) ?? []) files.delete(p);
      return true;
    }
    if (cmd === "create_untitled_canvas") {
      const path = "Untitled.canvas";
      files.set(path, "");
      return { path, name: path };
    }
    if (cmd === "save_canvas") {
      files.set(String(args.path), String(args.content));
      return null;
    }
    if (cmd === "create_note") {
      const raw = String(args.name);
      const path = raw.endsWith(".md") ? raw : `${raw}.md`;
      files.set(path, "");
      return { path, name: path };
    }
    if (cmd === "save_note") {
      files.set(String(args.path), String(args.content));
      return null;
    }
    return null;
  },
  setIpcTimingListener: vi.fn(),
}));

describe("benchServices.writeFixtureFile", () => {
  beforeEach(() => {
    files.clear();
  });

  it("writes .canvas fixtures with a .canvas path and persists JSON payload", async () => {
    const { benchServices } = await import("./services");
    const payload = '{"nodes":[{"id":"n0"}],"edges":[]}';
    const path = await benchServices.writeFixtureFile(
      "bench-canvas-50.canvas",
      payload,
    );

    expect(path.endsWith(".canvas")).toBe(true);
    expect(path.endsWith(".canvas.md")).toBe(false);
    expect(files.get(path)).toBe(payload);
  });
});
