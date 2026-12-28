import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseViewportSpecs, resolveStaticPath, startStaticServer } from "./web-audit";

const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "basalt-web-audit-test-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("static-site visual audit helpers", () => {
  it("parses viewport specs with optional names and DPR", () => {
    expect(parseViewportSpecs("desktop:1440x900,mobile:390x844@2")).toEqual([
      { name: "desktop", width: 1440, height: 900, dpr: 1 },
      { name: "mobile", width: 390, height: 844, dpr: 2 },
    ]);
    expect(() => parseViewportSpecs("bad")).toThrow(/expected WxH/);
  });

  it("rejects path traversal and resolves nested routes", () => {
    const root = tempDir();
    expect(resolveStaticPath(root, "/../secret")).toBeNull();
    expect(resolveStaticPath(root, "/docs/intro")).toBe(
      path.join(root, "docs", "intro"),
    );
  });

  it("serves index, extensionless routes and 404s from a static root", async () => {
    const root = tempDir();
    fs.writeFileSync(path.join(root, "index.html"), "<html>home</html>");
    fs.mkdirSync(path.join(root, "docs"), { recursive: true });
    fs.writeFileSync(path.join(root, "docs", "intro.html"), "<html>intro</html>");
    fs.writeFileSync(path.join(root, "404.html"), "<html>missing</html>");
    const server = await startStaticServer(root);
    try {
      const home = await fetch(`${server.url}/`);
      expect(home.status).toBe(200);
      expect(await home.text()).toContain("home");
      const intro = await fetch(`${server.url}/docs/intro`);
      expect(intro.status).toBe(200);
      expect(await intro.text()).toContain("intro");
      const missing = await fetch(`${server.url}/nope`);
      expect(missing.status).toBe(404);
      expect(await missing.text()).toContain("missing");
    } finally {
      await server.close();
    }
  });
});
