import { describe, expect, it, vi } from "vitest";

import { convertFileSrc, hostCommands, trashPaths } from "./index";

describe("convertFileSrc", () => {
  it("puts the path after the localhost authority sentinel", () => {
    expect(convertFileSrc("/home/user/vault/note.png")).toBe(
      "asset://localhost//home/user/vault/note.png",
    );
  });

  it("encodes spaces, hashes and question marks per segment", () => {
    expect(convertFileSrc("/vault/IBM MainFrame/a#b?.png")).toBe(
      "asset://localhost//vault/IBM%20MainFrame/a%23b%3F.png",
    );
  });

  it("keeps Windows drive colons readable", () => {
    expect(convertFileSrc("C:/Users/alice/vault/a b.png")).toBe(
      "asset://localhost/C:/Users/alice/vault/a%20b.png",
    );
  });
});

describe("trashPaths", () => {
  it("dispatches host_trash_paths and unwraps success", async () => {
    const spy = vi
      .spyOn(hostCommands, "host_trash_paths")
      .mockResolvedValue({ ok: true, value: { success: true } });

    await expect(trashPaths(["a.md", "folder"])).resolves.toEqual({
      success: true,
    });
    expect(spy).toHaveBeenCalledWith({ paths: ["a.md", "folder"] });
    spy.mockRestore();
  });
});
